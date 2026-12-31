// Radwege-Abschnitte (Nutzer 12.12.: „Radwege wie die Vennbahn von Aachen nach Trier – viel zu lang, deshalb in Stücke zwischen
// Ortschaften teilen, die man sich zusammenpacken kann“). Quelle: markierte Radrouten aus OSM (route=bicycle, Netze icn/ncn/rcn) – die
// Kartenkacheln enthalten keine Radrouten. Seit 12.12. abends (Nutzer: „im Raum Aachen viele Linien übereinander, mal nur ein Stück,
// mal ein ganz langes – wild“) **ein Netz statt je Route**: alle Wege aller Routen zusammen, geteilt an Abzweigen (wo Routen sich
// treffen/trennen) und an Orten → jedes Stück liegt nur einmal auf der Karte, Name = Route mit dem größten Anteil (+ `also`).
// Knotenpunkt-Netze (NL/BE/NRW, `network:type=node_network`) eigene Ebene: Stück = Verbindung zweier Knoten („12 → 34“).
// Hier Lesen, Ketten, Knotenpunkte und Namen; das Teilen in Abschnitte steht in lib/waySections.ts.
// Ohne Abhängigkeiten (Test, Sammel-Aktion scripts/knoten); Laden in lib/bikeRoutesLoad.ts.
import type { Way } from './planLegs';

export type P = [number, number]; // [lng, lat]
export type BikeWay = { id: number; c: P[]; hw?: string; sf?: string };
/** `sym` = Wegzeichen aus OSM (`osmc:symbol`), fehlt bei Zellen aus älterem Vorrat */
export type BikeRef = { id: number; name: string; ref?: string; net: string; sym?: string };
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
  /** Wegzeichen (`osmc:symbol`) */
  sym?: string;
  /** noch nicht fertig: ein Ende hängt an Zellen, die noch nicht geladen sind (lib/waySections) */
  open?: boolean;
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
/** Lücken zwischen Wegenden bis dahin überbrücken (Kreisverkehre, Wege mit Abzweig in der Mitte) */
export const GAP = 40;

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
      cur = name && t['network:type'] !== 'node_network' ? { id: e.id, name, ref: t.ref && t.ref !== name ? t.ref : undefined, net: t.network ?? '', ...(t['osmc:symbol'] ? { sym: t['osmc:symbol'] } : {}), ways: [] } : null;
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

export const cumOf = (c: P[]) => {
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
export function knotSections(cells: KnotCell[], foot = false, loaded?: ReadonlySet<string>): { secs: BikeSection[]; knots: Knot[] } {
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
    const list = [...set].sort((x, y) => x - y).map((w) => ways.get(w)).filter((w): w is BikeWay => !!w);
    // hin und zurück getrennt gemappt (forward) → die längste Kette
    const ch = chainBikeWays(list).sort((x, y) => (y.ways.reduce((m, w) => m + w.d, 0) - x.ways.reduce((m, w) => m + w.d, 0)))[0];
    if (!ch) continue;
    const length = ch.ways.reduce((m, w) => m + w.d, 0);
    if (length < 100) continue;
    const a = near(ch.c[0]), b = near(ch.c[ch.c.length - 1]);
    secs.push({ id: `${foot ? 'w' : 'k'}${id}`, rel: id, name: 'Knotenpunkte', knot: true, ...(foot ? { foot } : {}), from: a?.ref, to: b?.ref, coords: ch.c, ways: ch.ways, length, ...(loaded && !ch.c.every((p) => loaded.has(`${Math.floor(p[1] / 0.25)},${Math.floor(p[0] / 0.25)}`)) ? { open: true } : {}) });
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
export function routesOn(s: Pick<BikeSection, 'rel' | 'name' | 'ref' | 'net' | 'sym' | 'also' | 'knot'>): BikeRef[] {
  if (s.knot) return [];
  const seen = new Set<string>();
  return [{ id: s.rel, name: s.name, ref: s.ref, net: s.net ?? '', ...(s.sym ? { sym: s.sym } : {}) }, ...(s.also ?? [])].filter((r) => !seen.has(routeKey(r)) && !!seen.add(routeKey(r)));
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
