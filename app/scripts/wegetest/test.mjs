// Einmaliger Test (15.12.): Welche Quelle liefert Fernwege zuverlässig und schnell? Wird danach wieder entfernt.
const T = async (name, f) => {
  const t = Date.now();
  try {
    const r = await f();
    console.log(`OK   ${name} · ${Date.now() - t} ms · ${r}`);
  } catch (e) {
    console.log(`FEHL ${name} · ${Date.now() - t} ms · ${e.message}`);
  }
};
const get = async (url, opt = {}) => {
  const res = await fetch(url, { ...opt, headers: { Accept: 'application/json', 'User-Agent': 'TREKKING Test', ...(opt.headers ?? {}) }, signal: AbortSignal.timeout(60e3) });
  const txt = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${txt.slice(0, 120)}`);
  return txt;
};
const ovp = (srv, ql) => get(srv, { method: 'POST', body: 'data=' + encodeURIComponent(ql), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
const ids = { 'Grünroute': 2201726, Eifelsteig: 1176757, Vennbahn: 84204 };
// 1) Suche
for (const [site, q] of [['cycling', 'Grünroute'], ['hiking', 'Eifelsteig'], ['hiking', 'GR 20'], ['hiking', 'Tour du Mont Blanc']]) {
  await T(`WMT direkt ${site} ${q}`, async () => {
    const t = await get(`https://${site}.waymarkedtrails.org/api/v1/list/search?query=${encodeURIComponent(q)}&limit=5`);
    return t.slice(0, 400).replace(/\s+/g, ' ');
  });
  await T(`WMT über trek-king /wegsuche ${q}`, async () => (await get(`https://trek-king.pages.dev/wegsuche?site=${site}&q=${encodeURIComponent(q)}`)).slice(0, 120));
}
const S = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://trek-king.pages.dev/overpass'];
for (const s of S)
  await T(`Overpass-Suche ${new URL(s).hostname}`, async () => {
    const j = JSON.parse(await ovp(s, `[out:json][timeout:25];relation["route"~"^(bicycle|mtb)$"]["network"~"^(icn|ncn|rcn)$"]["name"~"Grünroute",i];out tags 5;`));
    return `${j.elements?.length} Treffer ${j.remark ?? ''}`;
  });
// 2) Aufbau + Verlauf
for (const [n, id] of Object.entries(ids)) {
  await T(`OSM-API relations ${n}`, async () => (await get(`https://api.openstreetmap.org/api/0.6/relations.json?relations=${id}`)).length + ' B');
  await T(`OSM-API full ${n}`, async () => {
    const j = JSON.parse(await get(`https://api.openstreetmap.org/api/0.6/relation/${id}/full.json`));
    const r = j.elements.find((e) => e.type === 'relation' && e.id === id);
    return `${j.elements.length} Elemente, ${r.members.filter((m) => m.type === 'way').length} Wege, ${r.members.filter((m) => m.type === 'relation').length} Unter-Rel.`;
  });
  await T(`WMT Geometrie ${n}`, async () => (await get(`https://${n === 'Eifelsteig' ? 'hiking' : 'cycling'}.waymarkedtrails.org/api/v1/details/relation/${id}/geometry/geojson`)).length + ' B');
  for (const s of S.slice(0, 2))
    await T(`Overpass geom ${n} ${new URL(s).hostname}`, async () => {
      const t = await ovp(s, `[out:json][timeout:90];relation(id:${id});out geom;`);
      const j = JSON.parse(t);
      return `${t.length} B, ${j.elements?.length} Rel ${j.remark ?? ''}`;
    });
}
