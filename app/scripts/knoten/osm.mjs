// Vorrat aus OSM-Länderdateien statt Overpass (Nutzer 15.12.: „Overpass dauert ewig – andere Wege, Daten auf unsere Server“; Overpass lieferte
// an dem Tag nur 502/504). Die Aktion „Vorrat aus OSM-Dateien“ lädt je Land die Datei von Geofabrik, filtert mit osmium Rad-/Wanderrouten,
// Knotenpunkte und Orte heraus und gibt sie als OPL (Wege mit Koordinaten) hierher. Jede Zelle wird zur selben Overpass-Antwort, die
// lib/bikeQueries abfragen würde, und läuft durch dieselben Auswertungen (lib/bikeRoutes) → gleiches Format wie sammeln.mjs und die App.
//   node --experimental-strip-types osm.mjs zerlegen <land.opl> <ordner>      je Netz und Zelle eine Datei <ordner>/<netz>/<i>_<j>.json
//   node --experimental-strip-types osm.mjs hochladen <ordner>… --poly <land.poly>…   Zellen zusammenlegen (Grenzen), hochladen, Verzeichnis
// Kacheln (1°) gelten als gesammelt, wenn sie ganz in den Ländern liegen (9 Prüfpunkte in den Geofabrik-Umrissen) – nur dort werden Zellen
// geschrieben/gelöscht; Randkacheln bleiben bei sammeln.mjs bzw. unserem Server (functions/radwege.js).
import { createReadStream, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { gzipSync } from 'node:zlib';
import { knotFile, KNOT_BUCKET, PAD, SIZE, tileOf } from '../../src/lib/bikeQueries.ts';
import { parseBikeOverpass, parseKnotOverpass, simplify } from '../../src/lib/bikeRoutes.ts';
import { loipeTags } from '../../src/lib/loipenVorrat.ts';
import { merge, mergeLoipe } from './merge.mjs';

const [mode, ...args] = process.argv.slice(2);
const KINDS = ['route', 'hike', 'bike', 'foot', 'loipe'];
// Übersicht je Kachel (1°) für weit herausgezoomte Karten (Nutzer 19.12.: „Radwege viel früher anzeigen“): nur Linien, stark vereinfacht
const OVER = { oroute: 'route', ohike: 'hike' };
const PLACE = new Set(['city', 'town', 'village']);
const ROLES = new Set(['', 'forward', 'main']);

/** OPL-Text entschlüsseln: %hex% = Zeichen */
const unesc = (s) => s.replace(/%([0-9a-fA-F]+)%/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
function tagsOf(t) {
  const out = {};
  if (!t) return out;
  for (const kv of t.split(',')) {
    const i = kv.indexOf('=');
    if (i > 0) out[unesc(kv.slice(0, i))] = unesc(kv.slice(i + 1));
  }
  return out;
}
/** welches Netz eine Relation ist (dieselben Regeln wie BIKE_RELS / HIKE_RELS / knotQuery) */
function kindOf(t) {
  const node = t['network:type'] === 'node_network';
  if (t.route === 'bicycle') return node ? 'bike' : /^(icn|ncn|rcn)$/.test(t.network ?? '') ? 'route' : null;
  if (t.route === 'hiking' && node) return 'foot';
  if ((t.route === 'hiking' || t.route === 'foot') && !node && /^(iwn|nwn|rwn)$/.test(t.network ?? '')) return 'hike';
  return null;
}
const cellOf = (lat, lng) => `${Math.floor(lat / SIZE)},${Math.floor(lng / SIZE)}`;

async function zerlegen(file, dir) {
  const nodes = new Map(); // Zelle → Orte/Knoten (getaggte Punkte)
  const ways = new Map(); // id → { c: Float64Array [lon, lat, …], hw, sf, b: [w, s, e, n] }
  const rels = []; // { id, kind, tags, ways: [id] }
  const loipeRels = []; // { id, tags, ways: [id] }
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    const type = line[0];
    const f = {};
    for (const part of line.split(' ')) f[part[0]] = part.slice(1);
    const id = Number(line.slice(1, line.indexOf(' ')));
    if (type === 'n') {
      const t = tagsOf(f.T);
      const lng = Number(f.x), lat = Number(f.y);
      if (!f.x || !f.y) continue;
      if ((PLACE.has(t.place) && t.name) || t.rcn_ref || t.rwn_ref) {
        const k = cellOf(lat, lng);
        (nodes.get(k) ?? nodes.set(k, []).get(k)).push({ type: 'node', id, lat, lon: lng, tags: { name: t.name, place: t.place, rcn_ref: t.rcn_ref, rwn_ref: t.rwn_ref } });
      }
    } else if (type === 'w') {
      const t = tagsOf(f.T);
      const pts = [];
      for (const n of (f.N ?? '').split(',')) {
        const m = /x(-?[\d.]+)y(-?[\d.]+)/.exec(n);
        if (m) pts.push(Number(m[1]), Number(m[2]));
      }
      if (pts.length < 4) continue;
      const c = Float64Array.from(pts);
      let w = 180, s = 90, e = -180, nn = -90;
      for (let i = 0; i < c.length; i += 2) (w = Math.min(w, c[i])), (e = Math.max(e, c[i])), (s = Math.min(s, c[i + 1])), (nn = Math.max(nn, c[i + 1]));
      // Loipen-Wege behalten ihre Merkmale (Name, Stufe, Technik – Nutzer 19.12.: Loipen im Vorrat wie Radwege)
      ways.set(id, { c, hw: t.highway, sf: t.surface, b: [w, s, e, nn], lt: t['piste:type'] === 'nordic' ? loipeTags(t) : undefined });
    } else if (type === 'r') {
      const t = tagsOf(f.T);
      if (t['piste:type'] === 'nordic' && /^(piste|ski)$/.test(t.route ?? '')) {
        // Loipe: alle Wege, jede Rolle (wie `way(r.r)` in loipenQuery)
        const list = (f.M ?? '').split(',').filter((m) => m[0] === 'w').map((m) => Number(m.slice(1, m.indexOf('@'))));
        loipeRels.push({ id, tags: loipeTags(t), ways: list });
        continue;
      }
      const kind = kindOf(t);
      if (!kind) continue;
      const list = [];
      for (const m of (f.M ?? '').split(',')) {
        if (m[0] !== 'w') continue;
        const at = m.indexOf('@');
        if (ROLES.has(unesc(m.slice(at + 1)))) list.push(Number(m.slice(1, at)));
      }
      rels.push({ id, kind, tags: { name: t.name, 'name:de': t['name:de'], ref: t.ref, network: t.network, 'network:type': t['network:type'] }, ways: list });
    }
  }
  console.log(`${file}: ${ways.size} Wege, ${rels.length} Routen`);
  // je Netz und Zelle: Routen in Reihenfolge, je Route ihre Wege, die die Zelle berühren (wie `way(r.r:role)(bbox)`)
  const cells = Object.fromEntries(KINDS.map((k) => [k, new Map()]));
  for (const r of rels) {
    const per = cells[r.kind];
    for (const wid of r.ways) {
      const w = ways.get(wid);
      if (!w) continue;
      const [ww, s, e, n] = w.b;
      for (let i = Math.floor(s / SIZE); i <= Math.floor(n / SIZE); i++)
        for (let j = Math.floor(ww / SIZE); j <= Math.floor(e / SIZE); j++) {
          const k = `${i},${j}`;
          const m = per.get(k) ?? per.set(k, new Map()).get(k);
          (m.get(r) ?? m.set(r, []).get(r)).push(wid);
        }
    }
  }
  let n = 0;
  for (const kind of KINDS) {
    mkdirSync(`${dir}/${kind}`, { recursive: true });
    for (const [k, m] of cells[kind]) {
      const [i, j] = k.split(',').map(Number);
      const els = [{ type: 'count', id: 0, tags: { relations: String(m.size) } }];
      for (const [r, list] of m) {
        els.push({ type: 'relation', id: r.id, tags: r.tags });
        for (const wid of list) {
          const w = ways.get(wid);
          const geometry = [];
          for (let a = 0; a < w.c.length; a += 2) geometry.push({ lon: w.c[a], lat: w.c[a + 1] });
          els.push({ type: 'way', id: wid, tags: { highway: w.hw, surface: w.sf }, geometry });
        }
      }
      // Orte bzw. Knoten etwas über die Zelle hinaus (PAD), wie die Abfrage
      const [s, w, nn, e] = [i * SIZE - PAD, j * SIZE - PAD, (i + 1) * SIZE + PAD, (j + 1) * SIZE + PAD];
      const tag = kind === 'bike' ? 'rcn_ref' : kind === 'foot' ? 'rwn_ref' : null;
      for (let a = i - 1; a <= i + 1; a++)
        for (let b = j - 1; b <= j + 1; b++)
          for (const p of nodes.get(`${a},${b}`) ?? [])
            if (p.lat >= s && p.lat <= nn && p.lon >= w && p.lon <= e && (tag ? p.tags[tag] : PLACE.has(p.tags.place))) els.push(p);
      const json = { elements: els };
      const cell = kind === 'bike' ? parseKnotOverpass(json, 'rcn_ref') : kind === 'foot' ? parseKnotOverpass(json, 'rwn_ref') : parseBikeOverpass(json);
      if (!cell?.rels.length) continue;
      const out = kind === 'route' || kind === 'hike' ? { ...cell, ways: cell.ways.map((x) => ({ ...x, c: simplify(x.c) })) } : cell;
      writeFileSync(`${dir}/${kind}/${i}_${j}.json`, JSON.stringify(out));
      n++;
    }
  }
  n += loipenZerlegen(ways, loipeRels, dir);
  n += uebersicht(ways, rels, dir);
  console.log(`${dir}: ${n} Zellen`);
}

// Übersicht: je Netz (Radwege, Wanderwege) und Kachel (1°) alle Wege der Routen, auf ~60 m vereinfacht, 4 Nachkommastellen (~10 m) –
// Format lib/bikeOverview `OverviewTile` { l: [[lng, lat, lng, lat, …]] }, Rang je Linie (0 = EuroVelo/international, 1 = national, 2 = regional)
function uebersicht(ways, rels, dir) {
  const RANK = { icn: 0, iwn: 0, ncn: 1, nwn: 1, rcn: 2, rwn: 2 };
  let n = 0;
  for (const [over, kind] of Object.entries(OVER)) {
    const best = new Map(); // Weg → Rang
    for (const r of rels) if (r.kind === kind) for (const id of r.ways) if (ways.has(id)) best.set(id, Math.min(best.get(id) ?? 9, RANK[r.tags.network] ?? 2));
    const per = new Map(); // Kachel → [[Rang, flach]]
    for (const [id, rank] of best) {
      const w = ways.get(id);
      const pts = [];
      for (let a = 0; a < w.c.length; a += 2) pts.push([w.c[a], w.c[a + 1]]);
      const flat = simplify(pts, 60).flatMap(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]);
      const [ww, s, e, nn] = w.b;
      for (let i = Math.floor(s); i <= Math.floor(nn); i++)
        for (let j = Math.floor(ww); j <= Math.floor(e); j++) {
          const k = `${i},${j}`;
          (per.get(k) ?? per.set(k, []).get(k)).push([rank, flat]);
        }
    }
    mkdirSync(`${dir}/${over}`, { recursive: true });
    for (const [k, list] of per) {
      const [i, j] = k.split(',');
      writeFileSync(`${dir}/${over}/${i}_${j}.json`, JSON.stringify({ r: list.map((x) => x[0]), l: list.map((x) => x[1]) }));
      n++;
    }
  }
  return n;
}

// Loipen je Zelle: lose Loipen-Wege, die die Zelle berühren, und jede Loipen-Relation mit einem Weg in der Zelle samt ALLER ihrer Wege
// (die App lädt mehrere Zellen und legt sie zusammen – so ist eine Loipe nie halb). Format lib/loipenVorrat `LoipeCell`.
function loipenZerlegen(ways, loipeRels, dir) {
  const per = new Map(); // Zelle → { w: Set<id>, r: Set<rel> }
  const at = (k) => per.get(k) ?? per.set(k, { w: new Set(), r: new Set() }).get(k);
  const cellsOf = ([ww, s, e, n]) => {
    const out = [];
    for (let i = Math.floor(s / SIZE); i <= Math.floor(n / SIZE); i++) for (let j = Math.floor(ww / SIZE); j <= Math.floor(e / SIZE); j++) out.push(`${i},${j}`);
    return out;
  };
  for (const [id, w] of ways) if (w.lt) for (const k of cellsOf(w.b)) at(k).w.add(id);
  for (const r of loipeRels) {
    const mine = r.ways.filter((id) => ways.has(id));
    if (!mine.length) continue;
    const cells = new Set(mine.flatMap((id) => cellsOf(ways.get(id).b)));
    for (const k of cells) {
      const c = at(k);
      c.r.add(r);
      for (const id of mine) c.w.add(id);
    }
  }
  mkdirSync(`${dir}/loipe`, { recursive: true });
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  for (const [k, c] of per) {
    const [i, j] = k.split(',').map(Number);
    const w = [...c.w].map((id) => {
      const x = ways.get(id);
      return [id, x.lt ?? {}, Array.from(x.c, r6)];
    });
    const r = [...c.r].map((x) => [x.id, x.tags, x.ways.filter((id) => ways.has(id))]);
    writeFileSync(`${dir}/loipe/${i}_${j}.json`, JSON.stringify({ w, r }));
  }
  console.log(`${dir}: ${loipeRels.length} Loipen-Relationen, ${per.size} Loipen-Zellen`);
  return per.size;
}

// Geofabrik-Umriss (.poly): Ringe, „!“ = Loch
function readPoly(file) {
  const rings = [];
  let cur = null;
  for (const raw of readFileSync(file, 'utf8').split('\n').slice(1)) {
    const l = raw.trim();
    if (!l) continue;
    if (l === 'END') {
      if (cur) rings.push(cur), (cur = null);
      continue;
    }
    if (!cur) {
      cur = { hole: l.startsWith('!'), p: [] };
      continue;
    }
    const [x, y] = l.split(/\s+/).map(Number);
    cur.p.push([x, y]);
  }
  return rings;
}
function inRing(p, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
const inPoly = (p, rings) => rings.some((r) => !r.hole && inRing(p, r.p)) && !rings.some((r) => r.hole && inRing(p, r.p));

async function hochladen(dirs, polys) {
  const URL = 'https://tdvsadiodtpmwmywrfzn.supabase.co';
  const KEY = process.env.SUPABASE_SERVICE_KEY;
  // TROCKEN=1: nichts schreiben, nur mit dem Vorrat vergleichen
  const dry = !!process.env.TROCKEN;
  if (!KEY && !dry) throw new Error('SUPABASE_SERVICE_KEY fehlt');
  const auth = { Authorization: `Bearer ${KEY}`, apikey: KEY };
  const shapes = polys.map(readPoly);
  const box = shapes.flat().flatMap((r) => r.p);
  const [lo0, lo1, la0, la1] = [Math.min(...box.map((p) => p[0])), Math.max(...box.map((p) => p[0])), Math.min(...box.map((p) => p[1])), Math.max(...box.map((p) => p[1]))];
  // Kacheln ganz in den Ländern (Grenzkacheln zählen, wenn beide Länder dabei sind)
  const tiles = new Set();
  for (let lat = Math.floor(la0); lat <= Math.floor(la1); lat++)
    for (let lng = Math.floor(lo0); lng <= Math.floor(lo1); lng++) {
      const pts = [];
      for (const a of [0.01, 0.5, 0.99]) for (const b of [0.01, 0.5, 0.99]) pts.push([lng + b, lat + a]);
      if (pts.every((p) => shapes.some((s) => inPoly(p, s)))) tiles.add(`${lat},${lng}`);
    }
  console.log(`Kacheln ganz abgedeckt: ${tiles.size}`);
  const old = await fetch(`${URL}/storage/v1/object/public/${KNOT_BUCKET}/index.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!old?.v) console.log('Kein altes Verzeichnis – neu');
  const idx = { v: 1, at: '', bike: { tiles: {}, cells: {} }, foot: { tiles: {}, cells: {} }, route: { tiles: {}, cells: {} }, hike: { tiles: {}, cells: {} }, loipe: { tiles: {}, cells: {} }, ...(old?.v === 1 ? old : {}) };
  for (const k of [...KINDS, ...Object.keys(OVER)]) idx[k] ??= { tiles: {}, cells: {} };
  // Zellen gepackt (gzip, ~4× kleiner – mehr Länder im freien Supabase-Speicher), im Verzeichnis mit negativem Zeitstempel
  const put = async (path, body, type = 'application/json') => {
    if (dry) return;
    for (let a = 0; a < 5; a++) {
      const res = await fetch(`${URL}/storage/v1/object/${KNOT_BUCKET}/${path}`, { method: 'POST', headers: { ...auth, 'Content-Type': type, 'x-upsert': 'true', 'cache-control': '3600' }, body });
      if (res.ok) return;
      console.log(`  hochladen ${path}: ${res.status} ${(await res.text()).slice(0, 120)}`);
      await new Promise((r) => setTimeout(r, 3000 * (a + 1)));
    }
    throw new Error(`hochladen gescheitert: ${path}`);
  };
  let bytes = 0, files = 0;
  for (const kind of [...KINDS, ...Object.keys(OVER)]) {
    // Übersicht: Schlüssel = Kachel selbst (1°), sonst Zelle (0,25°)
    const tileKey = kind in OVER ? (k) => k : tileOf;
    // Zellen aller Länder zusammenlegen (Grenzzellen kommen aus zwei Dateien)
    const by = new Map();
    for (const d of dirs) {
      if (!existsSync(`${d}/${kind}`)) continue;
      for (const f of readdirSync(`${d}/${kind}`)) (by.get(f) ?? by.set(f, []).get(f)).push(`${d}/${kind}/${f}`);
    }
    const jobs = [];
    const got = {};
    for (const [f, list] of by) {
      const k = f.replace('.json', '').replace('_', ',');
      if (!tiles.has(tileKey(k))) continue;
      const parts = list.map((p) => JSON.parse(readFileSync(p, 'utf8')));
      const joined = parts.length < 2 ? parts[0] : kind in OVER ? { r: parts.flatMap((x) => x.r), l: parts.flatMap((x) => x.l) } : kind === 'loipe' ? mergeLoipe(parts) : merge(parts);
      const body = gzipSync(JSON.stringify(joined), { level: 9 });
      bytes += body.length;
      jobs.push([k, body]);
    }
    // 8 gleichzeitig
    for (let a = 0; a < jobs.length; a += 8) {
      await Promise.all(jobs.slice(a, a + 8).map(([k, body]) => put(`${knotFile(kind, k)}.gz`, body, 'application/gzip').then(() => (got[k] = -Date.now()))));
      files += Math.min(8, jobs.length - a);
      if (files % 400 < 8) console.log(`  ${kind}: ${files} Dateien, ${(bytes / 1e6).toFixed(0)} MB gepackt`);
    }
    // gesammelte Kacheln: alte Zellen ohne Netz weg, neue eintragen
    const part = idx[kind];
    const gone = Object.keys(part.cells).filter((k) => tiles.has(tileKey(k)) && !got[k]);
    // ungepackte Vorgänger (sammeln.mjs) der neuen Zellen und alle Dateien weggefallener Zellen löschen
    const del = [...Object.keys(got).filter((k) => part.cells[k] > 0).map((k) => knotFile(kind, k)), ...gone.flatMap((k) => [knotFile(kind, k), `${knotFile(kind, k)}.gz`])];
    if (dry) {
      const had = Object.keys(part.cells).filter((k) => tiles.has(tileKey(k)));
      console.log(`${kind} (trocken): neu ${Object.keys(got).length} Zellen, bisher ${had.length} in diesen Kacheln, davon ohne neue Daten ${gone.length}: ${gone.slice(0, 20).join(' ')}`);
      continue;
    }
    for (let a = 0; a < del.length; a += 100)
      await fetch(`${URL}/storage/v1/object/${KNOT_BUCKET}`, { method: 'DELETE', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: del.slice(a, a + 100) }) });
    for (const k of gone) delete part.cells[k];
    Object.assign(part.cells, got);
    const now = Date.now();
    for (const t of tiles) part.tiles[t] = now;
    console.log(`${kind}: ${Object.keys(got).length} Zellen hochgeladen, ${gone.length} entfernt, ${del.length} Dateien gelöscht`);
    const ix = JSON.stringify({ ...idx, at: new Date().toISOString() });
    await put('index.json', ix);
    // gepackt für die App (~6× kleiner, Berater 20.12.: Egress im freien Supabase-Tarif); index.json bleibt für alte Stände und die Skripte
    await put('index.json.gz', gzipSync(ix, { level: 9 }), 'application/gzip');
  }
  console.log(`Fertig: ${files} Dateien, ${(bytes / 1e6).toFixed(0)} MB gepackt`);
}

if (mode === 'zerlegen') await zerlegen(args[0], args[1]);
else if (mode === 'hochladen') {
  const i = args.indexOf('--poly');
  await hochladen(args.slice(0, i), args.slice(i + 1));
} else {
  console.error('Aufruf: osm.mjs zerlegen <datei.opl> <ordner> | hochladen <ordner>… --poly <datei.poly>…');
  process.exit(1);
}
