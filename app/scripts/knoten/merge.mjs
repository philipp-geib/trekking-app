// Zellen gleicher Art zusammenlegen (Stücke einer geteilten Zelle): Verbindungen/Wege je id, Knoten/Orte je Lage
export function merge(parts) {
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

// Loipen-Zellen (lib/loipenVorrat `LoipeCell`) zusammenlegen: Wege und Relationen je id einmal
export function mergeLoipe(parts) {
  const w = new Map(), r = new Map();
  for (const c of parts) {
    for (const x of c.w) if (!w.has(x[0])) w.set(x[0], x);
    for (const x of c.r) if (!r.has(x[0])) r.set(x[0], x);
  }
  return { w: [...w.values()], r: [...r.values()] };
}
