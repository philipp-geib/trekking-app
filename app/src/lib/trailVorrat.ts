// Fernwege aus dem eigenen Vorrat (Supabase Storage, gesammelt von scripts/fernwege/sammeln.mjs – Nutzer 15.12.: „immer ohne Fehler laden“).
// Rein (ohne Netz/React, auch vom Sammel-Skript genutzt): Formate, Etappen eines Wegs, Suche im Verzeichnis, Umbau in die Overpass-Form von trailOsm.

export const TRAIL_DIR = 'fernwege/';

/** Zeile im Verzeichnis: id, Name, Nummer, Netz, route, from, to, Superroute 0|1, gesammelt (ms, 0 = nur gefunden), Etappen mit Verlauf */
export type VorratRow = [number, string, string, string, string, string, string, 0 | 1, number, number?];
export type VorratIndex = { v: 2; at: string; tiles: Record<string, number>; trails: VorratRow[]; /** Abschnitt → Weg, in dessen Datei er steht */ parts: Record<string, number> };
export type VorratChild = { id: number; tags: Record<string, string>; subs: number[] };
/** Datei eines Wegs: Aufbau + Wege je Etappe ([lat, lng], vereinfacht) */
export type VorratTrail = { v: 1; id: number; tags: Record<string, string>; children: VorratChild[]; ways: Record<string, [number, number][][]>; /** Tags je Etappe (Name, from/to) */ leafTags?: Record<string, Record<string, string>> };

/** Etappen in Reihenfolge – wie createTrailProject (Kinder, bei Abschnitten deren Etappen; ohne Kinder der Weg selbst) */
export function vorratLeaves(id: number, children: { id: number; subs: number[] }[]): number[] {
  if (!children.length) return [id];
  return children.flatMap((c) => (c.subs.length ? c.subs : [c.id]));
}

/** Weg-Relation in der Form von Overpass `out geom` (nur Hauptwege), damit trailOsm `lineOf` sie zusammensetzt */
export function vorratRel(t: VorratTrail, leaf: number) {
  const w = t.ways[leaf];
  if (!w?.length) return undefined;
  return { type: 'relation', id: leaf, tags: t.leafTags?.[leaf] ?? {}, members: w.map((c) => ({ type: 'way' as const, ref: 0, role: '', geometry: c.map(([lat, lon]) => ({ lat, lon })) })) };
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s\-_.]+/g, '');

/** Suche im Verzeichnis: Nummer genau (ohne Leer-/Bindestrich), sonst alle Wörter im Namen; nur gesammelte Wege */
export function searchVorrat(idx: VorratIndex | null | undefined, q: string, max = 40): VorratRow[] {
  if (!idx) return [];
  const words = q.trim().split(/\s+/).map(fold).filter(Boolean);
  const whole = fold(q);
  if (whole.length < 2) return [];
  const out: VorratRow[] = [];
  for (const r of idx.trails) {
    if (!r[8]) continue;
    const name = fold(r[1]);
    if ((r[2] && fold(r[2]) === whole) || words.every((w) => name.includes(w))) out.push(r);
    if (out.length >= max) break;
  }
  return out;
}

/** Zeile → Treffer wie trailOsm `TrailInfo` */
export const vorratInfo = (r: VorratRow) => ({
  id: r[0],
  name: r[1],
  ref: r[2] || undefined,
  network: r[3] || undefined,
  route: r[4] || undefined,
  superroute: r[7] === 1,
  from: r[5] || undefined,
  to: r[6] || undefined,
});
