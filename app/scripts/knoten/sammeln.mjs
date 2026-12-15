// Knotenpunkte sammeln (Nutzer 13.12.: „ändern sich kaum – in einer Datenbank sichern, einmal im Monat aktualisieren“).
// Holt die Rad- und Wander-Knotenpunktnetze und die Radwege (NL/BE/LU/DE und Ränder) je Zelle von Overpass – genau die Abfrage und das Format der App
// (lib/bikeQueries `knotQuery`/`bikeQuery`, lib/bikeRoutes `parseKnotOverpass`/`parseBikeOverpass`; Radwege auf 3 m vereinfacht) – und legt sie in Supabase Storage ab (Bucket `knoten`, öffentlich lesbar).
// Die App liest dort zuerst (lib/bikeRoutesLoad `fromVorrat`), Overpass nur außerhalb.
//   SUPABASE_SERVICE_KEY=… node --experimental-strip-types scripts/knoten/sammeln.mjs
// Umgebung: KNOTEN_KACHELN="50,5 50,6" (nur diese 1°-Kacheln), KNOTEN_ALTER=30 (Tage; jüngere Kacheln überspringen, Radwege doppelt so lange),
// KNOTEN_MINUTEN=320 (danach sauber aufhören – nächster Lauf macht weiter), KNOTEN_NETZ=bike|foot|route|hike (hike = Wanderwege wie Eifelsteig, Nutzer 14.12.).
// Läuft täglich (nur, was fällig ist) als GitHub-Aktion „Knotenpunkte sammeln“ (.github/workflows/knotenpunkte.yml).
import { BIKE_RELS, HIKE_RELS, bikeQuery, knotFile, knotQuery, KNOT_BUCKET, SIZE } from '../../src/lib/bikeQueries.ts';
import { parseBikeOverpass, parseKnotOverpass, simplify } from '../../src/lib/bikeRoutes.ts';

const URL = 'https://tdvsadiodtpmwmywrfzn.supabase.co';
const KEY = process.env.SUPABASE_SERVICE_KEY;
if (!KEY) {
  console.error('SUPABASE_SERVICE_KEY fehlt (GitHub: Settings → Secrets and variables → Actions).');
  process.exit(1);
}
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const AGE = Number(process.env.KNOTEN_ALTER ?? 30) * 864e5;
const END = Date.now() + Number(process.env.KNOTEN_MINUTEN ?? 320) * 60e3;
const KINDS = process.env.KNOTEN_NETZ ? [process.env.KNOTEN_NETZ] : ['route', 'bike', 'foot', 'hike']; // Radwege zuerst (Nutzer 15.12.: „überall sehen“; leichter als Knoten)
// je Netz: Übersicht (welche Zellen), Abfrage und Auswertung einer Zelle (null = Antwort unvollständig)
const NETS = {
  bike: { rels: `rel["route"="bicycle"]["network:type"="node_network"]`, age: AGE, query: (k, sub) => knotQuery(k, false, sub), parse: (j) => parseKnotOverpass(j, 'rcn_ref'), has: (c) => c.ways.length || c.knots.length },
  foot: { rels: `rel["route"="hiking"]["network:type"="node_network"]`, age: AGE, query: (k, sub) => knotQuery(k, true, sub), parse: (j) => parseKnotOverpass(j, 'rwn_ref'), has: (c) => c.ways.length || c.knots.length },
  route: {
    rels: BIKE_RELS,
    age: AGE * 2,
    query: (k, sub) => bikeQuery(k, sub),
    parse: (j) => (j?.elements?.some((e) => e.type === 'count') ? parseBikeOverpass(j) : null),
    has: (c) => c.rels.length,
    slim: (c) => ({ ...c, ways: c.ways.map((w) => ({ ...w, c: simplify(w.c) })) }),
  },
  hike: {
    rels: HIKE_RELS,
    age: AGE * 2,
    query: (k, sub) => bikeQuery(k, sub, true),
    parse: (j) => (j?.elements?.some((e) => e.type === 'count') ? parseBikeOverpass(j) : null),
    has: (c) => c.rels.length,
    slim: (c) => ({ ...c, ways: c.ways.map((w) => ({ ...w, c: simplify(w.c) })) }),
  },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1°-Kacheln: NL/BE/LU/DE und Ränder (Nordfrankreich, Österreich, Schweiz, Dänemark) – leere Kacheln kosten eine kurze Abfrage.
// Aachen zuerst (dort wird am meisten gefahren), dann nach Entfernung.
const only = process.env.KNOTEN_KACHELN?.split(/\s+/).filter(Boolean);
const TILES = only ?? [];
if (!only) for (let lat = 47; lat <= 54; lat++) for (let lng = 2; lng <= 14; lng++) TILES.push(`${lat},${lng}`);
const far = (t) => {
  const [a, b] = t.split(',').map(Number);
  return Math.hypot(a + 0.5 - 50.75, (b + 0.5 - 6.05) * 0.63);
};
TILES.sort((x, y) => far(x) - far(y));

async function overpass(ql, tries = 8) {
  let last = '';
  for (let a = 0; a < tries; a++) {
    const url = SERVERS[a % SERVERS.length];
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(ql), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'TREKKING Knotenpunkte (monatlich)' }, signal: AbortSignal.timeout(240e3) });
      if (!res.ok) throw new Error(`${res.status}`);
      const j = JSON.parse(await res.text());
      if (/runtime error|timed out|out of memory|rate_limited/i.test(String(j.remark ?? ''))) throw new Error(`remark ${j.remark}`);
      return j;
    } catch (e) {
      last = `${new globalThis.URL(url).hostname} ${e.message}`;
      console.log(`  versuch ${a + 1}: ${last}`);
      if (a < tries - 1) await sleep(Math.min(120e3, 10e3 * (a + 1)));
    }
  }
  throw new Error(`Overpass gescheitert: ${last}`);
}

// Zellen gleicher Art zusammenlegen (Stücke einer geteilten Zelle): Verbindungen/Wege je id, Knoten/Orte je Lage
function merge(parts) {
  const rels = new Map(), ways = new Map(), pts = new Map();
  const ptKey = parts[0].knots ? 'knots' : 'places';
  for (const c of parts) {
    for (const r of c.rels) {
      const have = rels.get(r.id);
      if (!have) rels.set(r.id, { ...r, ways: [...r.ways] });
      else for (const w of r.ways) if (!have.ways.includes(w)) have.ways.push(w);
    }
    for (const w of c.ways) if (!ways.has(w.id)) ways.set(w.id, w);
    for (const p of c[ptKey]) pts.set(`${p.ref ?? p.name}@${p.lat},${p.lng}`, p);
  }
  return { rels: [...rels.values()], ways: [...ways.values()], [ptKey]: [...pts.values()] };
}
// Zelle holen; zu dicht (Overpass bricht ab) → in 2 × 2, dann 4 × 4 Stücke teilen (Nutzer 14.12.: Rad-Kacheln um NL/BE hingen stundenlang).
// Das Ergebnis bleibt eine Zelle im selben Format – die App merkt nichts davon.
async function cellOf(net, k) {
  const one = async (sub, tries) => {
    const c = net.parse(await overpass(net.query(k, sub), tries));
    if (!c) throw new Error(`Zelle ${k}${sub ? ` (${sub})` : ''}: Antwort ohne Zählung`);
    return c;
  };
  try {
    return await one(undefined, 2);
  } catch (e) {
    console.log(`  ${k}: ${e.message} → in Stücken`);
  }
  for (const n of [2, 4]) {
    try {
      const parts = [];
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) parts.push(await one([n, a, b], n === 4 ? 4 : 2));
      return merge(parts);
    } catch (e) {
      if (n === 4) throw e;
      console.log(`  ${k}: ${e.message} → feiner`);
    }
  }
}

const auth = { Authorization: `Bearer ${KEY}`, apikey: KEY };
async function put(path, data) {
  for (let a = 0; a < 4; a++) {
    const res = await fetch(`${URL}/storage/v1/object/${KNOT_BUCKET}/${path}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json', 'x-upsert': 'true', 'cache-control': '3600' }, body: JSON.stringify(data) });
    if (res.ok) return;
    console.log(`  hochladen ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    await sleep(5000 * (a + 1));
  }
  throw new Error(`hochladen gescheitert: ${path}`);
}
async function remove(paths) {
  if (!paths.length) return;
  await fetch(`${URL}/storage/v1/object/${KNOT_BUCKET}`, { method: 'DELETE', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) });
}

// Bucket anlegen (öffentlich lesbar); gibt es ihn schon, meldet Supabase einen Fehler – egal
const mk = await fetch(`${URL}/storage/v1/bucket`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: KNOT_BUCKET, name: KNOT_BUCKET, public: true }) });
console.log(`Bucket: ${mk.status}`);
const old = await fetch(`${URL}/storage/v1/object/public/${KNOT_BUCKET}/index.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const idx = { v: 1, at: '', bike: { tiles: {}, cells: {} }, foot: { tiles: {}, cells: {} }, route: { tiles: {}, cells: {} }, hike: { tiles: {}, cells: {} }, ...(old?.v === 1 ? old : {}) };
idx.route ??= { tiles: {}, cells: {} };
idx.hike ??= { tiles: {}, cells: {} };
const saveIdx = () => put('index.json', { ...idx, at: new Date().toISOString() });

let done = 0, failed = 0;
outer: for (const kind of KINDS) {
  const net = NETS[kind];
  const part = idx[kind];
  for (const tile of TILES) {
    if (Date.now() > END) {
      console.log('Zeit um – nächster Lauf macht weiter');
      break outer;
    }
    if (!only && Date.now() - (part.tiles[tile] ?? 0) < net.age) continue;
    const [lat, lng] = tile.split(',').map(Number);
    try {
      // welche Zellen der Kachel ein Netz haben: Umrisse aller Verbindungen
      const bb = await overpass(`[out:json][timeout:180];${net.rels}(${lat},${lng},${lat + 1},${lng + 1});out bb;`);
      const n = Math.round(1 / SIZE);
      const i0 = lat * n, j0 = lng * n;
      const want = new Set();
      for (const r of bb.elements ?? []) {
        const b = r.bounds;
        if (!b) continue;
        for (let i = Math.max(i0, Math.floor(b.minlat / SIZE)); i <= Math.min(i0 + n - 1, Math.floor(b.maxlat / SIZE)); i++)
          for (let j = Math.max(j0, Math.floor(b.minlon / SIZE)); j <= Math.min(j0 + n - 1, Math.floor(b.maxlon / SIZE)); j++) want.add(`${i},${j}`);
      }
      console.log(`${kind} ${tile}: ${(bb.elements ?? []).length} Verbindungen, ${want.size} Zellen`);
      const got = {};
      for (const k of want) {
        const cell = await cellOf(net, k);
        if (net.has(cell)) {
          await put(knotFile(kind, k), net.slim ? net.slim(cell) : cell);
          got[k] = Date.now();
        }
        await sleep(1000);
      }
      // Zellen der Kachel, die es nicht mehr gibt, löschen
      const gone = Object.keys(part.cells).filter((k) => {
        const [i, j] = k.split(',').map(Number);
        return i >= i0 && i < i0 + n && j >= j0 && j < j0 + n && !got[k];
      });
      await remove(gone.map((k) => knotFile(kind, k)));
      for (const k of gone) delete part.cells[k];
      Object.assign(part.cells, got);
      part.tiles[tile] = Date.now();
      await saveIdx();
      done++;
    } catch (e) {
      failed++;
      console.log(`${kind} ${tile}: ${e.message} – bleibt wie bisher`);
    }
  }
}
await saveIdx();
console.log(`Fertig: ${done} Kacheln neu, ${failed} gescheitert, Zellen Knoten Rad ${Object.keys(idx.bike.cells).length}, Wandern ${Object.keys(idx.foot.cells).length}, Radwege ${Object.keys(idx.route.cells).length}, Wanderwege ${Object.keys(idx.hike.cells).length}`);
if (!done && failed) process.exit(1);
