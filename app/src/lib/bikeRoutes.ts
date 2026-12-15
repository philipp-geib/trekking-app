// Radwege-Abschnitte (Nutzer 12.12.: „Radwege wie die Vennbahn von Aachen nach Trier – viel zu lang, deshalb in Stücke zwischen
// Ortschaften teilen, die man sich zusammenpacken kann“). Quelle: markierte Radrouten aus OSM (route=bicycle, Netze icn/ncn/rcn) – die
// Kartenkacheln enthalten keine Radrouten. Seit 12.12. abends (Nutzer: „im Raum Aachen viele Linien übereinander, mal nur ein Stück,
// mal ein ganz langes – wild“) **ein Netz statt je Route**: alle Wege aller Routen zusammen, geteilt an Abzweigen (wo Routen sich
// treffen/trennen) und an Orten → jedes Stück liegt nur einmal auf der Karte, Name = Route mit dem größten Anteil (+ `also`).
// Knotenpunkt-Netze (NL/BE/NRW, `network:type=node_network`) eigene Ebene: Stück = Verbindung zweier Knoten („12 → 34“).
// Ohne Abhängigkeiten (Test); Laden in lib/bikeRoutesLoad.ts.
import type { Way } from './planLegs';

type P = [number, number]; // [lng, lat]
export type BikeWay = { id: number; c: P[]; hw?: string; sf?: string };
export type BikeRef = { id: number; name: string; ref?: string; net: string };
export type BikeRel = BikeRef & { ways: number[] };
export type BikePlace = { name: string; lat: number; lng: number; k: number };
/** gemerkte Zelle: Routen, ihre Wege (nur die in der Zelle) und Orte */
export type BikeCell = { rels: BikeRel[]; ways: BikeWay[]; places: BikePlace[] };

export type BikeSection = {
  id: string;
  rel: number;
  /** Name der Route („Vennbahn“, „RurUfer-Radweg“) */
  name: string;
  ref?: string;
  /** Netz der Route (icn = EuroVelo, ncn, rcn) */
  net?: string;
  /** weitere Routen auf diesem Stück (≥ 30 %), z. B. EuroVelo auf der Vennbahn */
  also?: BikeRef[];
  /** Schlüssel (`routeKey`) aller Routen mit merklichem Anteil (≥ 15 %) – für den ganzen Verlauf einer Route (`courseOf`) */
  on?: string[];
  /** Knotenpunkt-Netz: `from`/`to` sind die Nummern der Knoten */
  knot?: boolean;
  /** Wander-Knotenpunkt-Netz (statt Rad) */
  foot?: boolean;
  /** Orte an den Enden (Richtung = Richtung der Linie) */
  from?: string;
  to?: string;
  coords: P[];
  /** Wegeart je Stück wie bei BRouter-Abschnitten (planLegs `Way`, `end` = letzter Punkt) */
  ways: Way[];
  length: number;
};

/** Ort: Stadt 3, Kleinstadt 2, Dorf 1 (größere Orte sind bessere Abschnittsenden) */
const RANK: Record<string, number> = { city: 3, town: 2, village: 1 };
/** Ort (Dorf) höchstens so weit neben dem Weg, um dort zu teilen (Kleinstadt/Stadt 1,5×) */
const NEAR = 1200;
/** Abschnitte zwischen Orten mindestens / höchstens so lang (m) – Nutzer 12.12.: „kleinere, sinnvolle Teile“, ohne Ort dazwischen gern länger */
const MIN = 3000;
const MAX = 12000;
/** an Abzweigen nur teilen, wenn beide Teile mindestens so lang sind (in Städten liegen Abzweige dicht) */
const JMIN = 700;
/** einzelne kurze Stücke ohne Anschluss (Reste am Rand der geladenen Gegend) weglassen */
const MIN_CHAIN = 1000;
/** Lücken zwischen Wegenden bis dahin überbrücken (Kreisverkehre, Wege mit Abzweig in der Mitte) */
const GAP = 40;

const R = 6371000;
const RAD = Math.PI / 180;
export function dist(a: P, b: P): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLng = (b[0] - a[0]) * RAD * Math.cos(((a[1] + b[1]) / 2) * RAD);
  return R * Math.sqrt(dLat * dLat + dLng * dLng);
}
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

type El = { type: string; id: number; tags?: Record<string, string>; geometry?: ({ lat: number; lon: number } | null)[]; lat?: number; lon?: number };

/** Overpass-Antwort (je Route: Relation, danach ihre Wege; am Ende Orte) → Zelle */
export function parseBikeOverpass(json: unknown): BikeCell {
  const els = ((json as { elements?: El[] })?.elements ?? []) as El[];
  const rels: BikeRel[] = [];
  const ways = new Map<number, BikeWay>();
  const places: BikePlace[] = [];
  let cur: BikeRel | null = null;
  for (const e of els) {
    if (e.type === 'relation') {
      const t = e.tags ?? {};
      const name = (t.name ?? t['name:de'] ?? t.ref ?? '').trim();
      cur = name && t['network:type'] !== 'node_network' ? { id: e.id, name, ref: t.ref && t.ref !== name ? t.ref : undefined, net: t.network ?? '', ways: [] } : null;
      if (cur) rels.push(cur);
    } else if (e.type === 'way' && cur) {
      cur.ways.push(e.id);
      if (!ways.has(e.id)) {
        const c = (e.geometry ?? []).filter((g): g is { lat: number; lon: number } => !!g).map((g) => [r6(g.lon), r6(g.lat)] as P);
        if (c.length >= 2) ways.set(e.id, { id: e.id, c, hw: e.tags?.highway, sf: e.tags?.surface });
      }
    } else if (e.type === 'node' && e.tags?.name && RANK[e.tags.place ?? ''] && e.lat != null && e.lon != null) {
      places.push({ name: e.tags.name, lat: r6(e.lat), lng: r6(e.lon), k: RANK[e.tags.place!] });
    }
  }
  for (const r of rels) r.ways = r.ways.filter((id) => ways.has(id));
  return { rels: rels.filter((r) => r.ways.length), ways: [...ways.values()], places };
}

type Chain = { c: P[]; ways: Way[] };

/** Wege einer Route zu Ketten verbinden: gemeinsame Enden (bzw. ≤ GAP m), an Abzweigen geht es so gerade wie möglich weiter. */
export function chainBikeWays(list: BikeWay[]): Chain[] {
  const segs = list.filter((w) => w.c.length >= 2 && dist(w.c[0], w.c[w.c.length - 1]) > 1);
  const n = segs.length;
  if (!n) return [];
  // Enden: 2i = Anfang, 2i+1 = Ende von segs[i]; zusammengelegt (Union-Find), erst gleiche Punkte, dann nahe offene Enden
  const parent = Array.from({ length: 2 * n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const unite = (a: number, b: number) => void (parent[find(a)] = find(b));
  const at = (e: number) => (e % 2 ? segs[e >> 1].c[segs[e >> 1].c.length - 1] : segs[e >> 1].c[0]);
  const exact = new Map<string, number>();
  for (let e = 0; e < 2 * n; e++) {
    const k = at(e).join(',');
    const o = exact.get(k);
    if (o == null) exact.set(k, e);
    else unite(e, o);
  }
  const deg = () => {
    const d = new Map<number, number>();
    for (let e = 0; e < 2 * n; e++) d.set(find(e), (d.get(find(e)) ?? 0) + 1);
    return d;
  };
  let d = deg();
  const open = Array.from({ length: 2 * n }, (_, e) => e).filter((e) => d.get(find(e)) === 1);
  // nahe offene Enden paarweise (nächste zuerst)
  const pairs: [number, number, number][] = [];
  for (let i = 0; i < open.length; i++)
    for (let j = i + 1; j < open.length; j++) {
      if (open[i] >> 1 === open[j] >> 1) continue;
      const m = dist(at(open[i]), at(open[j]));
      if (m <= GAP) pairs.push([m, open[i], open[j]]);
    }
  pairs.sort((a, b) => a[0] - b[0]);
  const used = new Set<number>();
  for (const [, a, b] of pairs) {
    if (used.has(a) || used.has(b)) continue;
    used.add(a), used.add(b);
    unite(a, b);
  }
  d = deg();
  // je Knoten die anliegenden Enden; an Abzweigen (≥ 3) die zwei Enden verbinden, die am geradesten weiterführen
  const byNode = new Map<number, number[]>();
  for (let e = 0; e < 2 * n; e++) {
    const k = find(e);
    byNode.set(k, [...(byNode.get(k) ?? []), e]);
  }
  /** Richtung, in die ein Ende vom Knoten wegführt (Punkt ~30 m weiter auf dem Weg) */
  const away = (e: number): P => {
    const c = segs[e >> 1].c;
    const pts = e % 2 ? [...c].reverse() : c;
    let k = 1;
    while (k < pts.length - 1 && dist(pts[0], pts[k]) < 30) k++;
    return [pts[k][0] - pts[0][0], pts[k][1] - pts[0][1]];
  };
  const angle = (a: P, b: P) => {
    const cos = (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) || 1);
    return Math.acos(Math.max(-1, Math.min(1, cos)));
  };
  const link = new Map<number, number>(); // Ende → Ende, mit dem es weitergeht
  for (const ends of byNode.values()) {
    if (ends.length < 2) continue;
    const free = new Set(ends);
    // Paare nach Geradheit (180° = gerade weiter)
    const cand: [number, number, number][] = [];
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++) if (ends[i] >> 1 !== ends[j] >> 1) cand.push([angle(away(ends[i]), away(ends[j])), ends[i], ends[j]]);
    cand.sort((a, b) => b[0] - a[0]);
    for (const [ang, a, b] of cand) {
      if (!free.has(a) || !free.has(b)) continue;
      // an Abzweigen nur, wenn es nicht spitz zurückgeht
      if (ends.length > 2 && ang < Math.PI / 2) continue;
      free.delete(a), free.delete(b);
      link.set(a, b), link.set(b, a);
    }
  }
  const seen = new Set<number>();
  const out: Chain[] = [];
  const walk = (startEnd: number) => {
    // startEnd = Ende eines Wegs, an dem die Kette beginnt → der Weg wird von dort aus durchlaufen
    const c: P[] = [];
    const ways: Way[] = [];
    let e: number | undefined = startEnd;
    while (e != null && !seen.has(e >> 1)) {
      const s = segs[e >> 1];
      seen.add(e >> 1);
      const pts = e % 2 ? [...s.c].reverse() : s.c;
      const add = c.length && dist(c[c.length - 1], pts[0]) < 0.5 ? pts.slice(1) : pts;
      c.push(...add);
      ways.push({ d: 0, highway: s.hw ?? 'cycleway', ...(s.sf ? { surface: s.sf } : {}), end: c.length - 1 });
      const other = e ^ 1; // anderes Ende desselben Wegs
      e = link.get(other);
    }
    if (c.length >= 2) out.push({ c, ways });
  };
  // erst von offenen Enden aus, dann übrige (Ringe)
  for (let e = 0; e < 2 * n; e++) if (!link.has(e) && !seen.has(e >> 1)) walk(e);
  for (let e = 0; e < 2 * n; e += 2) if (!seen.has(e >> 1)) walk(e);
  // Meter je Weg
  for (const ch of out) {
    let from = 0;
    for (const w of ch.ways) {
      let m = 0;
      for (let k = from + 1; k <= w.end!; k++) m += dist(ch.c[k - 1], ch.c[k]);
      w.d = Math.round(m);
      from = w.end!;
    }
  }
  return out;
}

const cumOf = (c: P[]) => {
  const out = [0];
  for (let i = 1; i < c.length; i++) out.push(out[i - 1] + dist(c[i - 1], c[i]));
  return out;
};

/** Teilstück [i, j] einer Kette samt Wegearten (Indizes neu ab 0) */
export function sliceChain(ch: Chain, i: number, j: number): Chain {
  const c = ch.c.slice(i, j + 1);
  const ways: Way[] = [];
  let from = 0;
  for (const w of ch.ways) {
    const a = Math.max(from, i), b = Math.min(w.end!, j);
    from = w.end!;
    if (b <= a) continue;
    let m = 0;
    for (let k = a + 1; k <= b; k++) m += dist(ch.c[k - 1], ch.c[k]);
    ways.push({ ...w, d: Math.round(m), end: b - i });
  }
  return { c, ways };
}

/** Stellen zum Teilen: Orte nah am Weg, je mindestens MIN auseinander, größere Orte bevorzugt; dazwischen höchstens MAX. */
export function cutPoints(c: P[], places: BikePlace[]): { i: number; name: string }[] {
  const cum = cumOf(c);
  const len = cum[cum.length - 1];
  // je Ort der nächste Punkt der Linie – nur Orte im Rechteck um die Linie, erst grob (jeder 8. Punkt), dann genau daneben
  const near: { i: number; s: number; name: string; k: number }[] = [];
  let w = Infinity, so = Infinity, e = -Infinity, no = -Infinity;
  for (const p of c) (w = Math.min(w, p[0])), (e = Math.max(e, p[0])), (so = Math.min(so, p[1])), (no = Math.max(no, p[1]));
  const pad = 0.03;
  for (const pl of places) {
    if (pl.lng < w - pad * 1.6 || pl.lng > e + pad * 1.6 || pl.lat < so - pad || pl.lat > no + pad) continue;
    const q: P = [pl.lng, pl.lat];
    let best = Infinity, bi = -1;
    for (let i = 0; i < c.length; i += 8) {
      const m = dist(q, c[i]);
      if (m < best) (best = m), (bi = i);
    }
    for (let i = Math.max(0, bi - 8); i <= Math.min(c.length - 1, bi + 8); i++) {
      const m = dist(q, c[i]);
      if (m < best) (best = m), (bi = i);
    }
    if (bi >= 0 && best <= NEAR * (pl.k >= 2 ? 1.5 : 1)) near.push({ i: bi, s: cum[bi], name: pl.name, k: pl.k });
  }
  near.sort((a, b) => a.s - b.s);
  const out: { i: number; name: string }[] = [];
  let last = 0;
  for (let n = 0; n < near.length; n++) {
    const p = near[n];
    if (p.s - last < MIN || len - p.s < MIN / 2) continue;
    // in den nächsten 4 km ein größerer Ort? dann lieber dort (solange es nicht zu lang wird)
    const better = near.slice(n + 1).find((q) => q.s - p.s <= 4000 && q.k > p.k && q.s - last <= MAX && len - q.s >= MIN / 2);
    const pick = better ?? p;
    out.push({ i: pick.i, name: pick.name });
    last = pick.s;
    if (better) n = near.indexOf(better);
  }
  // zu lange Stücke ohne Ort gleichmäßig teilen
  const bounds = [{ i: 0, name: '' }, ...out, { i: c.length - 1, name: '' }];
  const full: { i: number; name: string }[] = [];
  for (let k = 1; k < bounds.length; k++) {
    const a = bounds[k - 1], b = bounds[k];
    const span = cum[b.i] - cum[a.i];
    const parts = Math.ceil(span / MAX);
    for (let m = 1; m < parts; m++) {
      const goal = cum[a.i] + (span * m) / parts;
      let i = a.i;
      while (i < b.i && cum[i] < goal) i++;
      full.push({ i, name: '' });
    }
    if (k < bounds.length - 1) full.push(b);
  }
  return full;
}

/** nächster Ort zu einem Punkt (für Enden ohne Ort), höchstens 3 km */
function placeNear(p: P, places: BikePlace[]): string | undefined {
  let best = 3000, name: string | undefined;
  for (const pl of places) {
    const m = dist(p, [pl.lng, pl.lat]) / (1 + 0.25 * (pl.k - 1));
    if (m < best) (best = m), (name = pl.name);
  }
  return name;
}

/** Titel-Route bevorzugt: eigene Namen (rcn „Vennbahn“) vor D-Routen und EuroVelo (die nennt `also`) */
const NET_PREF: Record<string, number> = { lcn: 0, rcn: 0, ncn: 1, icn: 2, lwn: 0, rwn: 0, nwn: 1, iwn: 2 };

type Strand = {
  c: P[];
  ways: Way[];
  /** Routen je Eintrag in `ways` */
  rels: number[][];
  /** Punkt-Indizes, an denen geteilt werden darf (Abzweig oder Wechsel der Route) */
  cuts: number[];
  /** Enden ohne Anschluss */
  dead: [boolean, boolean];
};

/**
 * Wege aller Routen als ein Netz: gleiche Punkte = ein Knoten (offene Enden ≤ GAP zusammengelegt, sonst ≤ 15 m an den nächsten Punkt eines
 * anderen Wegs), Wege an Abzweigen geteilt; Stränge laufen an Abzweigen so gerade wie möglich weiter, bevorzugt auf derselben Route.
 */
export function bikeStrands(list: BikeWay[], relsOf: (way: number) => number[]): Strand[] {
  const segs = list.filter((w) => w.c.length >= 2 && dist(w.c[0], w.c[w.c.length - 1]) + (w.c.length > 2 ? 2 : 0) > 1);
  if (!segs.length) return [];
  const key = (p: P) => `${p[0]},${p[1]}`;
  const inc = new Map<string, number>();
  const bump = (k: string, n: number) => inc.set(k, (inc.get(k) ?? 0) + n);
  for (const w of segs) {
    bump(key(w.c[0]), 1);
    bump(key(w.c[w.c.length - 1]), 1);
    for (let i = 1; i < w.c.length - 1; i++) bump(key(w.c[i]), 2);
  }
  const alias = new Map<string, string>();
  const canon = (k: string) => {
    let r = k;
    while (alias.has(r)) r = alias.get(r)!;
    return r;
  };
  // offene Enden (nur ein Weg dort)
  const open: { k: string; p: P; w: number }[] = [];
  segs.forEach((w, wi) => {
    for (const p of [w.c[0], w.c[w.c.length - 1]]) if (inc.get(key(p)) === 1) open.push({ k: key(p), p, w: wi });
  });
  const pairs: [number, number, number][] = [];
  for (let i = 0; i < open.length; i++)
    for (let j = i + 1; j < open.length; j++) {
      if (open[i].w === open[j].w || Math.abs(open[i].p[1] - open[j].p[1]) > 0.0005) continue;
      const m = dist(open[i].p, open[j].p);
      if (m <= GAP) pairs.push([m, i, j]);
    }
  pairs.sort((a, b) => a[0] - b[0]);
  const used = new Set<number>();
  for (const [, i, j] of pairs) {
    if (used.has(i) || used.has(j)) continue;
    used.add(i), used.add(j);
    alias.set(open[i].k, open[j].k);
  }
  // übrige offene Enden an einen Punkt eines anderen Wegs ≤ 15 m (Radweg endet neben der Straße, auf der die Route weitergeht)
  const rest = open.filter((_, i) => !used.has(i));
  if (rest.length) {
    const G = 0.0004;
    const grid = new Map<string, { p: P; w: number }[]>();
    const gk = (p: P) => `${Math.floor(p[0] / G)},${Math.floor(p[1] / G)}`;
    segs.forEach((w, wi) => w.c.forEach((p) => (grid.get(gk(p)) ?? grid.set(gk(p), []).get(gk(p))!).push({ p, w: wi })));
    for (const o of rest) {
      const x = Math.floor(o.p[0] / G), y = Math.floor(o.p[1] / G);
      let best = 15, to: P | null = null;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const q of grid.get(`${x + dx},${y + dy}`) ?? []) {
            if (q.w === o.w) continue;
            const m = dist(o.p, q.p);
            if (m < best) (best = m), (to = q.p);
          }
      if (to && canon(key(to)) !== canon(o.k)) alias.set(o.k, key(to));
    }
  }
  const cinc = new Map<string, number>();
  for (const [k, n] of inc) cinc.set(canon(k), (cinc.get(canon(k)) ?? 0) + n);
  const junction = (k: string) => (cinc.get(canon(k)) ?? 0) >= 3;

  // Stücke zwischen Abzweigen
  type Atom = { c: P[]; a: string; b: string; hw?: string; sf?: string; rels: number[] };
  const atoms: Atom[] = [];
  for (const w of segs) {
    let from = 0;
    for (let i = 1; i < w.c.length; i++) {
      if (i < w.c.length - 1 && !junction(key(w.c[i]))) continue;
      const c = w.c.slice(from, i + 1);
      atoms.push({ c, a: canon(key(c[0])), b: canon(key(c[c.length - 1])), hw: w.hw, sf: w.sf, rels: relsOf(w.id) });
      from = i;
    }
  }
  // Enden: 2i = Anfang, 2i+1 = Ende von atoms[i]
  const nodeOf = (e: number) => (e % 2 ? atoms[e >> 1].b : atoms[e >> 1].a);
  const byNode = new Map<string, number[]>();
  for (let e = 0; e < 2 * atoms.length; e++) (byNode.get(nodeOf(e)) ?? byNode.set(nodeOf(e), []).get(nodeOf(e))!).push(e);
  const away = (e: number): P => {
    const c = atoms[e >> 1].c;
    const pts = e % 2 ? [...c].reverse() : c;
    let k = 1;
    while (k < pts.length - 1 && dist(pts[0], pts[k]) < 30) k++;
    return [pts[k][0] - pts[0][0], pts[k][1] - pts[0][1]];
  };
  const angle = (a: P, b: P) => {
    const cos = (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) || 1);
    return Math.acos(Math.max(-1, Math.min(1, cos)));
  };
  const shares = (x: number[], y: number[]) => x.some((r) => y.includes(r));
  const link = new Map<number, number>();
  for (const ends of byNode.values()) {
    if (ends.length === 2) {
      if (ends[0] !== ends[1]) link.set(ends[0], ends[1]), link.set(ends[1], ends[0]);
      continue;
    }
    if (ends.length < 3) continue;
    const cand: [number, number, number][] = [];
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++) {
        if (ends[i] >> 1 === ends[j] >> 1) continue;
        const same = shares(atoms[ends[i] >> 1].rels, atoms[ends[j] >> 1].rels);
        const ang = angle(away(ends[i]), away(ends[j]));
        // an Abzweigen nur weiter, wenn es nicht spitz zurückgeht; dieselbe Route darf enger abbiegen
        if (ang < (same ? Math.PI / 3 : Math.PI / 2)) continue;
        cand.push([ang + (same ? 0.6 : 0), ends[i], ends[j]]);
      }
    cand.sort((a, b) => b[0] - a[0]);
    const free = new Set(ends);
    for (const [, a, b] of cand) {
      if (!free.has(a) || !free.has(b)) continue;
      free.delete(a), free.delete(b);
      link.set(a, b), link.set(b, a);
    }
  }
  const deg = (k: string) => byNode.get(k)?.length ?? 0;
  const seen = new Set<number>();
  const out: Strand[] = [];
  const walk = (startEnd: number) => {
    const st: Strand = { c: [], ways: [], rels: [], cuts: [], dead: [deg(nodeOf(startEnd)) === 1, false] };
    let e: number | undefined = startEnd;
    let prev: number[] | null = null;
    let lastNode = nodeOf(startEnd);
    while (e != null && !seen.has(e >> 1)) {
      const at = atoms[e >> 1];
      seen.add(e >> 1);
      const pts = e % 2 ? [...at.c].reverse() : at.c;
      if (st.c.length) {
        // Grenze: Abzweig (≥ 3 Wege) oder die Route wechselt ganz
        const k = nodeOf(e);
        if (deg(k) >= 3 || (prev && !shares(prev, at.rels))) st.cuts.push(st.c.length - 1);
      }
      const add = st.c.length && dist(st.c[st.c.length - 1], pts[0]) < 0.5 ? pts.slice(1) : pts;
      st.c.push(...add);
      st.ways.push({ d: 0, highway: at.hw ?? 'cycleway', ...(at.sf ? { surface: at.sf } : {}), end: st.c.length - 1 });
      st.rels.push(at.rels);
      prev = at.rels;
      lastNode = nodeOf(e ^ 1);
      e = link.get(e ^ 1);
    }
    st.dead[1] = deg(lastNode) === 1;
    if (st.c.length >= 2) out.push(st);
  };
  for (let e = 0; e < 2 * atoms.length; e++) if (!link.has(e) && !seen.has(e >> 1)) walk(e);
  for (let e = 0; e < 2 * atoms.length; e += 2) if (!seen.has(e >> 1)) walk(e);
  for (const st of out) {
    let from = 0;
    for (const w of st.ways) {
      let m = 0;
      for (let k = from + 1; k <= w.end!; k++) m += dist(st.c[k - 1], st.c[k]);
      w.d = Math.round(m);
      from = w.end!;
    }
  }
  return out;
}

const idOf = (a: P, b: P, len: number) => {
  const [x, y] = [`${a[0].toFixed(3)},${a[1].toFixed(3)}`, `${b[0].toFixed(3)},${b[1].toFixed(3)}`].sort();
  return `${x}:${y}:${Math.round(len / 100)}`;
};

/** Abschnitte des ganzen Netzes der geladenen Zellen (gleiche Route aus mehreren Zellen zusammengelegt, gemeinsame Wege nur einmal) */
/** `foot`: Wanderwege (Abschnitte mit Wander-Symbol, Ids `h…`) */
export function bikeSections(cells: BikeCell[], foot = false): BikeSection[] {
  const ways = new Map<number, BikeWay>();
  const rels = new Map<number, BikeRef>();
  const relsOf = new Map<number, number[]>();
  const places = new Map<string, BikePlace>();
  for (const cell of cells) {
    for (const w of cell.ways) if (!ways.has(w.id)) ways.set(w.id, w);
    for (const r of cell.rels) {
      if (!rels.has(r.id)) rels.set(r.id, { id: r.id, name: r.name, ref: r.ref, net: r.net });
      for (const id of r.ways) {
        const l = relsOf.get(id) ?? relsOf.set(id, []).get(id)!;
        if (!l.includes(r.id)) l.push(r.id);
      }
    }
    for (const p of cell.places) places.set(`${p.name}|${p.lat.toFixed(2)},${p.lng.toFixed(2)}`, p);
  }
  const pl = [...places.values()];
  const list = [...ways.values()].filter((w) => relsOf.has(w.id));
  const out: BikeSection[] = [];
  for (const st of bikeStrands(list, (id) => relsOf.get(id) ?? [])) {
    const cum = cumOf(st.c);
    const len = cum[cum.length - 1];
    if (len < MIN_CHAIN && st.dead[0] && st.dead[1]) continue;
    // an Abzweigen teilen (beide Teile ≥ JMIN), dazwischen an Orten
    const ends: { i: number; name: string }[] = [{ i: 0, name: '' }];
    let last = 0;
    const jc = st.cuts.filter((i) => {
      if (cum[i] - last < JMIN || len - cum[i] < JMIN) return false;
      last = cum[i];
      return true;
    });
    for (const j of [...jc, st.c.length - 1]) {
      const a = ends[ends.length - 1].i;
      for (const p of cutPoints(st.c.slice(a, j + 1), pl)) ends.push({ i: a + p.i, name: p.name });
      ends.push({ i: j, name: '' });
    }
    for (let k = 1; k < ends.length; k++) {
      const a = ends[k - 1], b = ends[k];
      if (b.i - a.i < 1) continue;
      const length = cum[b.i] - cum[a.i];
      if (length < 150) continue;
      const s = sliceChain(st, a.i, b.i);
      // Anteil je Route
      const cov = new Map<number, number>();
      let from = 0;
      st.ways.forEach((w, n) => {
        const x = Math.max(from, a.i), y = Math.min(w.end!, b.i);
        from = w.end!;
        if (y <= x) return;
        const m = cum[y] - cum[x];
        for (const r of st.rels[n]) cov.set(r, (cov.get(r) ?? 0) + m);
      });
      const max = Math.max(0, ...cov.values());
      const order = [...cov.entries()].filter(([r]) => rels.has(r)).sort((x, y) => y[1] - x[1]);
      const main = order
        .filter(([, m]) => m >= 0.6 * max)
        .sort((x, y) => (NET_PREF[rels.get(x[0])!.net] ?? 1) - (NET_PREF[rels.get(y[0])!.net] ?? 1) || y[1] - x[1])[0];
      if (!main) continue;
      const r = rels.get(main[0])!;
      const also = order.filter(([id, m]) => id !== r.id && m >= 0.3 * length && rels.get(id)!.name !== r.name).map(([id]) => rels.get(id)!);
      const on = [...new Set(order.filter(([, m]) => m >= 0.15 * length).map(([id]) => routeKey(rels.get(id)!)))];
      const fromName = a.name || placeNear(s.c[0], pl);
      const toName = b.name || placeNear(s.c[s.c.length - 1], pl);
      out.push({
        id: `${foot ? 'h' : ''}${idOf(s.c[0], s.c[s.c.length - 1], length)}`,
        ...(foot ? { foot } : {}),
        rel: r.id,
        name: r.name,
        ref: r.ref,
        net: r.net,
        ...(also.length ? { also } : {}),
        ...(on.length > 1 ? { on } : {}),
        from: fromName,
        to: toName !== fromName ? toName : undefined,
        coords: s.c,
        ways: s.ways,
        length,
      });
    }
  }
  return out;
}

// ——— Knotenpunkt-Netze (NL/BE/NRW …, Nutzer 12.12.: „als Option anzeigen“, Rad und Wandern) ———

export type Knot = { ref: string; lat: number; lng: number };
/** gemerkte Zelle des Knotenpunkt-Netzes: Verbindungen (Relationen) mit ihren Wegen, Knoten mit Nummer */
export type KnotCell = { rels: { id: number; ways: number[] }[]; ways: BikeWay[]; knots: Knot[] };

/** Linie vereinfachen (Douglas-Peucker, tol m) – Knotenpunkt-Netze sind dicht, gemerkt wird je Zelle */
export function simplify(c: P[], tol = 3): P[] {
  if (c.length <= 2) return c;
  const keep = new Uint8Array(c.length);
  keep[0] = keep[c.length - 1] = 1;
  const stack: [number, number][] = [[0, c.length - 1]];
  const kx = Math.cos(c[0][1] * RAD) * R * RAD, ky = R * RAD;
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const ax = c[i][0] * kx, ay = c[i][1] * ky, bx = c[j][0] * kx - ax, by = c[j][1] * ky - ay;
    const l2 = bx * bx + by * by;
    let best = -1, bi = -1;
    for (let k = i + 1; k < j; k++) {
      const px = c[k][0] * kx - ax, py = c[k][1] * ky - ay;
      const t = l2 ? Math.max(0, Math.min(1, (px * bx + py * by) / l2)) : 0;
      const d = Math.hypot(px - t * bx, py - t * by);
      if (d > best) (best = d), (bi = k);
    }
    if (best > tol) {
      keep[bi] = 1;
      stack.push([i, bi], [bi, j]);
    }
  }
  return c.filter((_, i) => keep[i]);
}

/** Overpass-Antwort (Zählung, je Verbindung Relation + Wege, dann Knoten) → Zelle; ohne Zählung = kaputte Antwort (null).
 *  Knotennummer: Rad `rcn_ref`, Wandern `rwn_ref` */
export function parseKnotOverpass(json: unknown, tag = 'rcn_ref'): KnotCell | null {
  const els = ((json as { elements?: El[] })?.elements ?? []) as El[];
  if (!els.some((e) => e.type === 'count')) return null;
  const rels: KnotCell['rels'] = [];
  const ways = new Map<number, BikeWay>();
  const knots: Knot[] = [];
  let cur: KnotCell['rels'][number] | null = null;
  for (const e of els) {
    if (e.type === 'relation') rels.push((cur = { id: e.id, ways: [] }));
    else if (e.type === 'way' && cur) {
      cur.ways.push(e.id);
      if (!ways.has(e.id)) {
        const c = simplify((e.geometry ?? []).filter((g): g is { lat: number; lon: number } => !!g).map((g) => [r6(g.lon), r6(g.lat)] as P));
        if (c.length >= 2) ways.set(e.id, { id: e.id, c, hw: e.tags?.highway, sf: e.tags?.surface });
      }
    } else if (e.type === 'node' && e.tags?.[tag] && e.lat != null && e.lon != null) knots.push({ ref: e.tags[tag], lat: r6(e.lat), lng: r6(e.lon) });
  }
  for (const r of rels) r.ways = r.ways.filter((id) => ways.has(id));
  return { rels: rels.filter((r) => r.ways.length), ways: [...ways.values()], knots };
}

/** Knoten höchstens so weit vom Ende einer Verbindung */
const KNOT_NEAR = 80;

/** Verbindungen zwischen Knoten (je Relation ein Stück „12 → 34“) und die Knoten selbst */
export function knotSections(cells: KnotCell[], foot = false): { secs: BikeSection[]; knots: Knot[] } {
  const ways = new Map<number, BikeWay>();
  const rels = new Map<number, Set<number>>();
  const knots = new Map<string, Knot>();
  for (const cell of cells) {
    for (const w of cell.ways) if (!ways.has(w.id)) ways.set(w.id, w);
    for (const r of cell.rels) {
      const set = rels.get(r.id) ?? rels.set(r.id, new Set()).get(r.id)!;
      r.ways.forEach((id) => set.add(id));
    }
    for (const k of cell.knots) knots.set(`${k.ref}@${k.lat.toFixed(4)},${k.lng.toFixed(4)}`, k);
  }
  const ks = [...knots.values()];
  const near = (p: P) => {
    let best = KNOT_NEAR, out: Knot | undefined;
    for (const k of ks) {
      if (Math.abs(k.lat - p[1]) > 0.001) continue;
      const m = dist(p, [k.lng, k.lat]);
      if (m < best) (best = m), (out = k);
    }
    return out;
  };
  const secs: BikeSection[] = [];
  for (const [id, set] of rels) {
    const list = [...set].map((w) => ways.get(w)).filter((w): w is BikeWay => !!w);
    // hin und zurück getrennt gemappt (forward) → die längste Kette
    const ch = chainBikeWays(list).sort((x, y) => (y.ways.reduce((m, w) => m + w.d, 0) - x.ways.reduce((m, w) => m + w.d, 0)))[0];
    if (!ch) continue;
    const length = ch.ways.reduce((m, w) => m + w.d, 0);
    if (length < 100) continue;
    const a = near(ch.c[0]), b = near(ch.c[ch.c.length - 1]);
    secs.push({ id: `${foot ? 'w' : 'k'}${id}`, rel: id, name: 'Knotenpunkte', knot: true, ...(foot ? { foot } : {}), from: a?.ref, to: b?.ref, coords: ch.c, ways: ch.ways, length });
  }
  return { secs, knots: ks };
}

/** Abschnitt umdrehen (Richtung der Tour) */
export function flipSection(s: BikeSection): BikeSection {
  const n = s.coords.length - 1;
  const ways: Way[] = [];
  let prev = 0;
  const ends = s.ways.map((w) => {
    const r = { w, a: prev, b: w.end! };
    prev = w.end!;
    return r;
  });
  for (let k = ends.length - 1; k >= 0; k--) ways.push({ ...ends[k].w, end: n - ends[k].a });
  return { ...s, coords: [...s.coords].reverse(), ways, from: s.to, to: s.from };
}

/** Route über Ländergrenzen hinweg gleich: EuroVelo/nationale Routen per Nummer (OSM teilt sie je Land: „EuroVelo 3 – part Germany“ / „part Belgium 1“), sonst per Name */
export function routeKey(r: { name: string; ref?: string; net?: string }): string {
  return r.ref && /^(icn|ncn|iwn|nwn)$/.test(r.net ?? '') ? `${r.net}:${r.ref.replace(/\s+/g, '').toUpperCase()}` : r.name;
}

/** kurzer Name für die Auswahl („EuroVelo 3 – Pilgrim's Route – part Germany …“ → „EuroVelo 3“) */
export function routeLabel(r: { name: string; ref?: string; net?: string }): string {
  const ev = r.net === 'icn' ? /^EV\s*(\d+)$/i.exec(r.ref ?? '') ?? /^EuroVelo\s*(\d+)/i.exec(r.name) : null;
  return ev ? `EuroVelo ${ev[1]}` : r.name;
}

/** Routen auf einem Abschnitt zum Auswählen (Haupt-Route + `also`), je Route einmal */
export function routesOn(s: Pick<BikeSection, 'rel' | 'name' | 'ref' | 'net' | 'also' | 'knot'>): BikeRef[] {
  if (s.knot) return [];
  const seen = new Set<string>();
  return [{ id: s.rel, name: s.name, ref: s.ref, net: s.net ?? '' }, ...(s.also ?? [])].filter((r) => !seen.has(routeKey(r)) && !!seen.add(routeKey(r)));
}

/** ganzer (geladener) Verlauf der Route `key` (`routeKey`): alle übrigen Abschnitte, auf denen sie läuft (Nutzer 15.12.: „ganzen Weg eingezeichnet“) */
export function courseOf<T extends Pick<BikeSection, 'id' | 'name' | 'ref' | 'net' | 'also' | 'on' | 'knot' | 'foot'>>(secs: T[], s: Pick<BikeSection, 'id' | 'foot'>, key: string): T[] {
  return secs.filter((x) => x.id !== s.id && !x.knot && !!x.foot === !!s.foot && (routeKey(x) === key || !!x.on?.includes(key) || !!x.also?.some((r) => routeKey(r) === key)));
}

/** Name eines Wegpunkts an einem Ende („Vennbahn · Roetgen“) */
export const bikePointName = (s: Pick<BikeSection, 'name' | 'knot'>, place?: string) => (s.knot ? (place ? `Knotenpunkt ${place}` : 'Knotenpunkt') : place ? `${s.name} · ${place}` : s.name);

/** Mitte eines Abschnitts (Rad-Symbol) */
export function sectionMid(s: Pick<BikeSection, 'coords' | 'length'>): { lat: number; lng: number } {
  const half = s.length / 2;
  let m = 0;
  for (let i = 1; i < s.coords.length; i++) {
    const d = dist(s.coords[i - 1], s.coords[i]);
    if (m + d >= half) {
      const t = d ? (half - m) / d : 0;
      const a = s.coords[i - 1], b = s.coords[i];
      return { lng: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t };
    }
    m += d;
  }
  const c = s.coords[s.coords.length - 1];
  return { lng: c[0], lat: c[1] };
}

/** Prüfer „liegt ≤ tol m neben der Linie“ (Linie als [lng, lat]-Punkte, grob über ein Raster ~100 m, Linie verdichtet auf ≤ 20 m) */
export function nearLine(line: P[], tol = 30): (p: P) => boolean {
  const cell = 0.001;
  const grid = new Map<string, P[]>();
  const put = (p: P) => {
    const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`;
    const a = grid.get(k);
    if (a) a.push(p);
    else grid.set(k, [p]);
  };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const n = Math.max(1, Math.ceil(dist(a, b) / 20));
    for (let k = 0; k < n; k++) put([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  if (line.length) put(line[line.length - 1]);
  return (p: P) => {
    const x = Math.floor(p[0] / cell), y = Math.floor(p[1] / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const q of grid.get(`${x + dx},${y + dy}`) ?? []) if (dist(p, q) <= tol) return true;
    return false;
  };
}

/** Anteil des Abschnitts, der auf der Linie liegt (≤ tol m) */
export function shareOn(s: Pick<BikeSection, 'coords'>, line: P[], tol = 30): number {
  if (line.length < 2 || s.coords.length < 2) return 0;
  const close = nearLine(line, tol);
  let on = 0, all = 0;
  const step = Math.max(1, Math.floor(s.coords.length / 60));
  for (let i = 0; i < s.coords.length; i += step) {
    all++;
    if (close(s.coords[i])) on++;
  }
  return all ? on / all : 0;
}
