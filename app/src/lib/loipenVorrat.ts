// Loipen im Vorrat (Supabase Storage, Bucket `knoten`, Netz `loipe`; Nutzer 19.12.: „Loipen immer direkt sehen wie Radwege, auf den Server“).
// Die Aktion „Vorrat aus OSM-Dateien“ (scripts/knoten/osm.mjs) legt je Zelle (0,25°) eine knappe Datei ab; hier wird daraus wieder eine
// Overpass-Antwort für parseLoipen (lib/loipen). Rein, ohne Netz – mit Test.

/** Zell-Datei: Wege [id, Merkmale, lng/lat flach (6 Stellen)] und Loipen-Relationen [id, Merkmale, Weg-Ids] */
export type LoipeCell = { w: [number, Record<string, string>, number[]][]; r: [number, Record<string, string>, number[]][] };

const KEEP = new Set(['name', 'ref', 'lit', 'area', 'route', 'website', 'contact:website', 'opening_hours', 'operator']);

/** Merkmale, die lib/loipen liest (Name, Stufe, Technik, Licht) – Rest fällt weg, spart Speicher */
export function loipeTags(t: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(t)) if (v != null && (k.startsWith('piste:') || KEEP.has(k))) out[k] = v;
  return out;
}

/** Zellen (0,25°) eines Rechtecks [w, s, e, n] als `i,j` */
export function loipeCellsOf([w, s, e, n]: [number, number, number, number], size = 0.25): string[] {
  const out: string[] = [];
  for (let i = Math.floor(s / size); i <= Math.floor(n / size); i++) for (let j = Math.floor(w / size); j <= Math.floor(e / size); j++) out.push(`${i},${j}`);
  return out;
}

/**
 * Zellen zu einer Overpass-Antwort zusammenlegen (Wege/Relationen je Id einmal). Knoten-Ids gibt es im Vorrat nicht: gleiche Koordinate =
 * gleicher Knoten (OSM-Wege teilen ihre Knoten exakt) – reicht für das Verketten in parseLoipen.
 */
export function loipenFromCells(cells: LoipeCell[]): { elements: unknown[] } {
  const ids = new Map<string, number>();
  const nodeOf = (lng: number, lat: number) => {
    const k = `${lng},${lat}`;
    let n = ids.get(k);
    if (n == null) ids.set(k, (n = ids.size + 1));
    return n;
  };
  const ways = new Map<number, unknown>();
  const rels = new Map<number, unknown>();
  for (const c of cells) {
    for (const [id, tags, flat] of c?.w ?? []) {
      if (ways.has(id) || !Array.isArray(flat) || flat.length < 4) continue;
      const nodes: number[] = [];
      const geometry: { lat: number; lon: number }[] = [];
      for (let a = 0; a + 1 < flat.length; a += 2) {
        nodes.push(nodeOf(flat[a], flat[a + 1]));
        geometry.push({ lon: flat[a], lat: flat[a + 1] });
      }
      ways.set(id, { type: 'way', id, tags, nodes, geometry });
    }
    for (const [id, tags, list] of c?.r ?? [])
      if (!rels.has(id)) rels.set(id, { type: 'relation', id, tags, members: list.map((ref) => ({ type: 'way', ref, role: '' })) });
  }
  return { elements: [...ways.values(), ...rels.values()] };
}
