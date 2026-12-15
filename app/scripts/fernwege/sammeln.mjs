// Fernwege sammeln (Nutzer 15.12.: „Wege sollen in die Datenbank, damit sie immer ohne Fehler laden“).
// Findet alle Wander-/Radfernwege der Netze iwn/nwn/icn/ncn und rwn/rcn in ganz Europa (Overpass, je Kachel),
// holt Aufbau (Etappen/Abschnitte) und Verlauf und legt sie in Supabase Storage ab (Bucket `knoten`, öffentlich lesbar):
//   fernwege/index.json   Liste zum Suchen + was gesammelt ist (lib/trailVorrat `VorratIndex`)
//   fernwege/<id>.json    ein Weg: Aufbau + Wege je Etappe (lib/trailVorrat `VorratTrail`)
// Die App liest dort zuerst (lib/trailOsm), Overpass/OSM-API nur für Wege, die hier fehlen.
//   SUPABASE_SERVICE_KEY=… node --experimental-strip-types scripts/fernwege/sammeln.mjs
// Umgebung: FERNWEG_MINUTEN=320 (danach sauber aufhören – nächster Lauf macht weiter), FERNWEG_ALTER=60 (Tage), FERNWEG_IDS="123 456" (nur diese Wege),
// FERNWEG_PROBE=1 (nichts hochladen, nur Größe zählen – für Schätzungen).
// Läuft 3× täglich im öffentlichen trekking-app (ios-shell/public/workflows/fernwege.yml), holt nur Fälliges – erster Durchlauf ganz Europa dauert Wochen.
import { simplify } from '../../src/lib/bikeRoutes.ts';
import { KNOT_BUCKET } from '../../src/lib/bikeQueries.ts';
import { TRAIL_DIR, vorratLeaves } from '../../src/lib/trailVorrat.ts';

const URL = 'https://tdvsadiodtpmwmywrfzn.supabase.co';
const KEY = process.env.SUPABASE_SERVICE_KEY;
const PROBE = !!process.env.FERNWEG_PROBE;
if (!KEY && !PROBE) {
  console.error('SUPABASE_SERVICE_KEY fehlt (GitHub: Settings → Secrets and variables → Actions).');
  process.exit(1);
}
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const API = 'https://api.openstreetmap.org/api/0.6';
const UA = { 'User-Agent': 'TREKKING Fernwege (taeglich, nur Faelliges)' };
const AGE = Number(process.env.FERNWEG_ALTER ?? 60) * 864e5;
const END = Date.now() + Number(process.env.FERNWEG_MINUTEN ?? 320) * 60e3;
const IDS = (process.env.FERNWEG_IDS ?? '').split(/\s+/).filter(Boolean).map(Number);
const ONLY = IDS.length ? IDS : undefined; // leeres Feld der Aktion = alles
// wie longTrails `SKIP_ROLES` (dort mit Import, den Node ohne Bundler nicht auflöst)
const SKIP = new Set(['alternative', 'excursion', 'approach', 'connection', 'link', 'backward', 'variant']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Kacheln (Nutzer 15.12.: „Rad- und Wanderwege von ganz Europa, gerade Alpenraum“): internationale/nationale Netze in 5°, regionale in 1° –
// leere Meer-Kacheln kosten nur eine kurze Abfrage. Reihenfolge: Heimatgegend (NL/BE/LU/DE) und 5°-Kacheln nach Entfernung von Aachen, dann Alpen, dann der Rest.
const TILES = [];
for (let lat = 35; lat < 72; lat += 5) for (let lng = -25; lng < 45; lng += 5) TILES.push({ k: `e${lat},${lng}`, b: [lat, lng, lat + 5, lng + 5], nets: 'iwn|nwn|icn|ncn' });
for (let lat = 35; lat <= 71; lat++) for (let lng = -25; lng <= 44; lng++) TILES.push({ k: `r${lat},${lng}`, b: [lat, lng, lat + 1, lng + 1], nets: 'rwn|rcn' });
const far = (t) => Math.hypot((t.b[0] + t.b[2]) / 2 - 50.75, ((t.b[1] + t.b[3]) / 2 - 6.05) * 0.63);
const home = (t) => t.k[0] === 'e' || (t.b[0] >= 47 && t.b[0] <= 54 && t.b[1] >= 2 && t.b[1] <= 14);
const alps = (t) => t.b[0] >= 43 && t.b[0] <= 48 && t.b[1] >= 5 && t.b[1] <= 16;
const prio = (t) => (home(t) ? 0 : alps(t) ? 1 : 2);
TILES.sort((x, y) => prio(x) - prio(y) || far(x) - far(y));

async function overpass(ql, tries = 6) {
  let last = '';
  for (let a = 0; a < tries; a++) {
    const url = SERVERS[a % SERVERS.length];
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(ql), headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...UA }, signal: AbortSignal.timeout(240e3) });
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

async function api(path) {
  for (let a = 0; a < 4; a++) {
    try {
      const res = await fetch(`${API}${path}`, { headers: { Accept: 'application/json', ...UA }, signal: AbortSignal.timeout(120e3) });
      if (res.status === 404 || res.status === 410) return null;
      if (!res.ok) throw new Error(`${res.status}`);
      return await res.json();
    } catch (e) {
      console.log(`  OSM-API ${path.slice(0, 60)}: ${e.message}`);
      await sleep(5000 * (a + 1));
    }
  }
  throw new Error(`OSM-API gescheitert: ${path.slice(0, 60)}`);
}

const auth = KEY ? { Authorization: `Bearer ${KEY}`, apikey: KEY } : {};
let bytes = 0;
async function put(path, data) {
  const body = JSON.stringify(data);
  bytes += body.length;
  if (PROBE) return;
  for (let a = 0; a < 4; a++) {
    const res = await fetch(`${URL}/storage/v1/object/${KNOT_BUCKET}/${path}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json', 'x-upsert': 'true', 'cache-control': '3600' }, body });
    if (res.ok) return;
    console.log(`  hochladen ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    await sleep(5000 * (a + 1));
  }
  throw new Error(`hochladen gescheitert: ${path}`);
}
async function remove(paths) {
  if (!paths.length || PROBE) return;
  await fetch(`${URL}/storage/v1/object/${KNOT_BUCKET}`, { method: 'DELETE', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) });
}

const isMain = (m) => !SKIP.has(m.role ?? '');
const subRels = (r) => (r?.members ?? []).filter((m) => m.type === 'relation' && isMain(m)).map((m) => m.ref);
const tagsOf = (t = {}) => Object.fromEntries(['name', 'name:de', 'name:en', 'ref', 'network', 'route', 'type', 'from', 'to'].filter((k) => t[k]).map((k) => [k, t[k]]));

async function relations(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    const d = await api(`/relations.json?relations=${ids.slice(i, i + 100).join(',')}`);
    out.push(...(d?.elements ?? []).filter((e) => e.type === 'relation'));
  }
  return out;
}
/** Wege (Koordinaten) einer Relation über die OSM-API (`full.json`) */
async function fullRel(id) {
  const d = await api(`/relation/${id}/full.json`);
  if (!d) return null;
  const nodes = new Map(), ways = new Map();
  let rel = null;
  for (const e of d.elements ?? []) {
    if (e.type === 'node') nodes.set(e.id, [e.lat, e.lon]);
    else if (e.type === 'way') ways.set(e.id, e.nodes ?? []);
    else if (e.type === 'relation' && e.id === id) rel = e;
  }
  if (!rel) return null;
  return { ...rel, members: (rel.members ?? []).map((m) => (m.type === 'way' && ways.has(m.ref) ? { ...m, c: ways.get(m.ref).map((n) => nodes.get(n)).filter(Boolean) } : m)) };
}
/** Verlauf mehrerer Relationen: Overpass `out geom` (4 auf einmal), fehlende einzeln über die OSM-API */
async function geomOf(ids) {
  const got = new Map();
  for (let i = 0; i < ids.length; i += 4) {
    const part = ids.slice(i, i + 4);
    const j = await overpass(`[out:json][timeout:180];relation(id:${part.join(',')});out geom;`, 2).catch(() => null);
    for (const r of j?.elements ?? []) got.set(r.id, { ...r, members: (r.members ?? []).map((m) => (m.geometry ? { ...m, c: m.geometry.filter(Boolean).map((g) => [g.lat, g.lon]) } : m)) });
    for (const id of part) if (!waysIn(got.get(id)).length && !subRels(got.get(id)).length) got.set(id, (await fullRel(id)) ?? got.get(id));
    await sleep(500);
  }
  return got;
}
const round = (c) => c.map(([lat, lng]) => [+lat.toFixed(5), +lng.toFixed(5)]);
// bikeRoutes.simplify rechnet mit [lng, lat]
const thin = (c) => simplify(c.map(([a, b]) => [b, a]), 3).map(([a, b]) => [b, a]);
const waysIn = (r) => (r?.members ?? []).filter((m) => m.type === 'way' && isMain(m) && m.c?.length >= 2).map((m) => round(thin(m.c)));

/** Wege einer Etappe; ohne eigene Wege (nur Abschnitte) bis 2 Ebenen tiefer, in Reihenfolge */
async function leafWays(id, rel, depth = 0) {
  const own = waysIn(rel);
  if (own.length || depth >= 2) return own;
  const kids = subRels(rel);
  if (!kids.length) return own;
  const g = await geomOf(kids);
  const out = [];
  for (const k of kids) out.push(...(await leafWays(k, g.get(k), depth + 1)));
  return out;
}

// --- Verzeichnis ------------------------------------------------------------------------------
const pub = `${URL}/storage/v1/object/public/${KNOT_BUCKET}/${TRAIL_DIR}`;
const old = await fetch(`${pub}index.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
/** v2 (v1 hatte Knotenpunkt-Verbindungen): tiles {kachel: Zeit}, trails [[id, name, ref, network, route, from, to, superroute 0|1, gesammelt (ms, 0 = offen), Teilwege]], parts {Abschnitt: Weg} */
const idx = old?.v === 2 ? old : { v: 2, at: '', tiles: {}, trails: [], parts: {} };
const byId = new Map(idx.trails.map((t) => [t[0], t]));
const saveIdx = async () => {
  idx.trails = [...byId.values()];
  await put(`${TRAIL_DIR}index.json`, { ...idx, at: new Date().toISOString() });
};

// 1) Wege finden (Kacheln, die fällig sind; höchstens die halbe Zeit)
const HALF = Date.now() + (END - Date.now()) / 2;
const TOP = '->.hits;rel(br.hits)->.par;rel.par.hits->.both;rel(r.both)->.kids;(.hits; - .kids;)->.top;.top out tags;';
if (!ONLY)
  for (const t of TILES) {
    if (Date.now() > HALF) break;
    if (Date.now() - (idx.tiles[t.k] ?? 0) < AGE) continue;
    const bb = t.b.join(',');
    try {
      const j = await overpass(`[out:json][timeout:180];(relation["route"~"^(hiking|foot|bicycle|mtb)$"]["network"~"^(${t.nets})$"]["network:type"!="node_network"](${bb});relation["type"="superroute"]["network"~"^(${t.nets})$"](${bb});)${TOP}`);
      let neu = 0;
      for (const r of j.elements ?? []) {
        const g = r.tags ?? {};
        const row = [r.id, g.name ?? g['name:de'] ?? g['name:en'] ?? g.ref ?? `Relation ${r.id}`, g.ref ?? '', g.network ?? '', g.route ?? '', g.from ?? '', g.to ?? '', g.type === 'superroute' ? 1 : 0];
        const have = byId.get(r.id);
        if (!have) neu++;
        byId.set(r.id, [...row, have?.[8] ?? 0]);
      }
      idx.tiles[t.k] = Date.now();
      console.log(`Kachel ${t.k}: ${(j.elements ?? []).length} Wege, ${neu} neu`);
      await saveIdx();
    } catch (e) {
      console.log(`Kachel ${t.k}: ${e.message} – später`);
    }
  }

// 2) Verlauf holen: fehlende zuerst, dann veraltete; internationale/nationale vor regionalen
const rank = { iwn: 0, icn: 0, nwn: 1, ncn: 1 };
const due = (ONLY ? ONLY.map((id) => byId.get(id) ?? [id, '', '', '', '', '', '', 0, 0]) : [...byId.values()].filter((t) => Date.now() - t[8] > AGE)).sort(
  (a, b) => +!!a[8] - +!!b[8] || (rank[a[3]] ?? 2) - (rank[b[3]] ?? 2),
);
console.log(`${byId.size} Wege bekannt, ${due.length} fällig`);
let done = 0, failed = 0, n = 0;
for (const row of due) {
  if (Date.now() > END) {
    console.log('Zeit um – nächster Lauf macht weiter');
    break;
  }
  const id = row[0];
  if (!ONLY && !byId.has(id)) continue; // inzwischen als Etappe eines anderen Wegs erkannt
  try {
    const [me] = await relations([id]);
    if (!me) {
      byId.delete(id);
      await remove([`${TRAIL_DIR}${id}.json`]);
      continue;
    }
    const kids = await relations(subRels(me));
    const kidById = new Map(kids.map((k) => [k.id, k]));
    const children = subRels(me).map((c) => kidById.get(c)).filter(Boolean).map((c) => ({ id: c.id, tags: tagsOf(c.tags), subs: subRels(c) }));
    const leaves = vorratLeaves(id, children);
    const g = await geomOf(leaves);
    const ways = {}, leafTags = {};
    for (const l of leaves) {
      if (g.get(l)?.tags) leafTags[l] = tagsOf(g.get(l).tags);
      const w = await leafWays(l, g.get(l));
      if (w.length) ways[l] = w;
    }
    if (!Object.keys(ways).length) throw new Error('kein Verlauf');
    await put(`${TRAIL_DIR}${id}.json`, { v: 1, id, tags: tagsOf(me.tags), children, ways, leafTags });
    // Abschnitte (EuroVelo je Land …) öffnet die App einzeln → zeigen auf diesen Weg
    for (const c of children) if (c.subs.length) idx.parts[c.id] = id;
    // Etappen/Abschnitte, die eine Kachel als eigenen Weg fand, gehören hierher → nicht doppelt in der Suche
    for (const k of [...children.map((c) => c.id), ...children.flatMap((c) => c.subs)])
      if (k !== id && byId.has(k)) {
        byId.delete(k);
        await remove([`${TRAIL_DIR}${k}.json`]);
      }
    const t = me.tags ?? {};
    byId.set(id, [id, t.name ?? t['name:de'] ?? t['name:en'] ?? t.ref ?? `Relation ${id}`, t.ref ?? '', t.network ?? '', t.route ?? '', t.from ?? '', t.to ?? '', t.type === 'superroute' ? 1 : 0, Date.now(), Object.keys(ways).length]);
    done++;
    console.log(`${id} ${row[1]}: ${leaves.length} Etappen, ${Object.keys(ways).length} mit Verlauf · gesamt ${(bytes / 1e6).toFixed(1)} MB`);
  } catch (e) {
    failed++;
    console.log(`${id} ${row[1]}: ${e.message} – bleibt wie bisher`);
  }
  if (++n % 20 === 0) await saveIdx();
}
await saveIdx();
console.log(`Fertig: ${done} Wege neu, ${failed} gescheitert, ${byId.size} bekannt, ${[...byId.values()].filter((t) => t[8]).length} mit Verlauf, hochgeladen ${(bytes / 1e6).toFixed(1)} MB`);
if (!done && failed) process.exit(1);
