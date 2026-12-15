// Einmalig (15.12.): Finden die geplanten Alpen-Einträge der festen Fernweg-Liste ihren Weg bei Waymarked Trails? Wird danach entfernt.
const L = [
  ['Alta Via 3', 'Alta Via (3|n[.] ?3)( |$)'], ['Alta Via 4', 'Alta Via (4|n[.] ?4)( |$)'], ['Alta Via 5', 'Alta Via (5|n[.] ?5)( |$)'], ['Alta Via 6', 'Alta Via (6|n[.] ?6)( |$)'],
  ['Alta Via Valle d Aosta', "Alta Via.*Aost|Valle d.Aosta"], ['Traumpfad München Venedig', 'Traumpfad|M(ü|ue)nchen.*Venedig'], ['Alpe-Adria-Trail', 'Alpe.?Adria.?Trail'],
  ['Maximiliansweg', 'Maximiliansweg'], ['Großer Walserweg', 'Walserweg'], ['Salzalpensteig', 'Salzalpen'], ['KAT Walk', 'KAT ?Walk'], ['Nordalpenweg', 'Nordalpenweg'],
  ['Zentralalpenweg', 'Zentralalpenweg'], ['Südalpenweg', 'S(ü|ue)dalpenweg'], ['Karnischer Höhenweg', 'Karnischer H(ö|oe)henweg|Friedensweg'], ['Meraner Höhenweg', 'Meraner H(ö|oe)henweg'],
  ['Venediger Höhenweg', 'Venediger H(ö|oe)henweg'], ['Schladminger Tauern Höhenweg', 'Schladminger Tauern'], ['Arnoweg', 'Arnoweg'], ['Tiroler Höhenweg', 'Tiroler H(ö|oe)henweg'],
  ['Glocknerrunde', 'Glocknerrunde'], ['Dachstein Rundwanderweg', 'Dachstein.?Rund'], ['Grande Traversata delle Alpi', 'Grande Traversata delle Alpi|GTA'], ['Tour Monte Rosa', 'Monte Rosa|Mont Rose'],
  ['Tour du Cervin', 'Tour du Cervin|Matterhorn'], ['Tour des Combins', 'Tour des Combins'], ['Trans Swiss Trail', 'Trans Swiss Trail'], ['Alpenpanoramaweg', 'Alpenpanorama'],
  ['Alpenpässeweg', 'Alpenp(ä|ae)sse'], ['Via Gottardo', 'Via Gottardo'], ['Via Spluga', 'Via Spluga'], ['Via Engiadina', 'Via Engiadina'], ['GR 52', null, 'GR 52'], ['GR 55', null, 'GR 55'],
  ['GR 58', null, 'GR 58'], ['Tour du Queyras', 'Queyras'], ['Tour de la Vanoise', 'Vanoise'], ['Juliana Trail', 'Juliana'], ['Slovenska planinska pot', 'Slovenska planinska pot|Slovenian Mountain'],
  ['Sentiero Italia', 'Sentiero Italia'], ['Lechquellenrunde', 'Lechquellen'], ['Ötztal Trek', '(Ö|Oe)tztal ?Trek'], ['Zillertaler Höhenweg', 'Zillertal'], ['Stubaier Höhenweg', 'Stubaier'],
  ['Adlerweg', '^Adlerweg'], ['Haute Route', 'Haute Route'], ['Via Alpina', 'Via Alpina'], ['Tour du Mont Blanc', 'Tour du Mont[ -]Blanc'],
];
const norm = (s) => (s ?? '').replace(/[\s-]/g, '').toUpperCase();
for (const [q, rx, ref] of L) {
  const t = Date.now();
  try {
    const r = await fetch(`https://hiking.waymarkedtrails.org/api/v1/list/search?query=${encodeURIComponent(ref ?? q)}&limit=20`, { headers: { Accept: 'application/json', 'User-Agent': 'TREKKING Test' } });
    const j = await r.json();
    const all = j.results ?? [];
    const fit = ref ? all.filter((h) => norm(h.ref) === norm(ref)) : all.filter((h) => new RegExp(rx, 'i').test(h.name));
    console.log(`${fit.length ? 'OK  ' : 'LEER'} ${q} · ${all.length} Treffer, ${fit.length} passend · ${fit.slice(0, 4).map((h) => `${h.name} [${h.group}] ${h.id}`).join(' | ') || all.slice(0, 3).map((h) => h.name).join(' | ')}`);
  } catch (e) {
    console.log(`FEHL ${q}: ${e.message}`);
  }
}
