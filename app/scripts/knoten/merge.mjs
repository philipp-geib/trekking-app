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
