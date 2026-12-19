// Overpass-Abfragen der Radwege/Knotenpunkte je Rasterzelle (0,25°). Ohne Laufzeit-Importe: auch die Sammel-Aktion
// (scripts/knoten/sammeln.mjs, Node mit --experimental-strip-types) nutzt sie, damit Vorrat und App dasselbe Format haben.

/** Zellgröße in Grad (wie lib/geoCells `cellKey`) */
export const SIZE = 0.25;
/** Orte bzw. Knoten etwas über die Zelle hinaus (Abschnittsenden an der Kante) */
export const PAD = 0.02;

/** Teil einer Zelle für die Sammel-Aktion (dichte Netze sprengen sonst die Overpass-Zeit): n × n Stücke, Stück [a, b] */
export type Sub = [n: number, a: number, b: number];
const boxOf = (k: string, pad = 0, sub?: Sub) => {
  const [i, j] = k.split(',').map(Number);
  const [n, a, b] = sub ?? [1, 0, 0];
  const d = SIZE / n;
  const s = i * SIZE + a * d, w = j * SIZE + b * d;
  return [s - pad, w - pad, s + d + pad, w + d + pad].map((v) => v.toFixed(4)).join(',');
};
const limit = (sub?: Sub) => (sub ? 180 : 0);
const roles = (b: string) => ['""', '"forward"', '"main"'].map((role) => `way(r.r:${role})(${b});`).join('');

/** Radrouten ohne Knotenpunkt-Netze (auch für die Kachel-Übersicht der Sammel-Aktion) */
export const BIKE_RELS = `rel["route"="bicycle"]["network"~"^(icn|ncn|rcn)$"]["network:type"!="node_network"]`;

/** markierte Wanderwege (Eifelsteig, Rheinsteig, regionale Wege; Nutzer 14.12.), ohne Knotenpunkt-Netze und ohne lokale Rundwege (zu dicht) */
export const HIKE_RELS = `rel["route"~"^(hiking|foot)$"]["network"~"^(iwn|nwn|rwn)$"]["network:type"!="node_network"]`;

/** Abfrage einer Zelle: Rad- bzw. Wanderrouten (ohne Knotenpunkt-Netze) mit ihren Wegen in der Zelle, danach Orte; Zählung = Antwort vollständig */
export function bikeQuery(k: string, sub?: Sub, foot = false): string {
  const b = boxOf(k, 0, sub);
  return (
    `[out:json][timeout:${limit(sub) || 50}];${foot ? HIKE_RELS : BIKE_RELS}(${b})->.rs;.rs out count;` +
    `foreach.rs->.r(.r out tags;(${roles(b)});out geom;);node["place"~"^(city|town|village)$"](${boxOf(k, PAD, sub)});out tags;`
  );
}

/** Abfrage einer Zelle des Knotenpunkt-Netzes (Rad bzw. Wandern): Zählung (leere Zelle ≠ kaputte Antwort), je Verbindung ihre Wege, dann Knoten mit Nummer */
export function knotQuery(k: string, foot = false, sub?: Sub): string {
  const b = boxOf(k, 0, sub);
  return (
    `[out:json][timeout:${limit(sub) || 60}];rel["route"="${foot ? 'hiking' : 'bicycle'}"]["network:type"="node_network"](${b})->.rs;.rs out count;` +
    `foreach.rs->.r(.r out ids;(${roles(b)});out geom;);node["${foot ? 'rwn_ref' : 'rcn_ref'}"](${boxOf(k, PAD, sub)});out;`
  );
}

/** Vorrat der Knotenpunkte und Radwege (Supabase Storage, Bucket `knoten`, von der Aktion „Knotenpunkte sammeln“) */
export const KNOT_BUCKET = 'knoten';
/** Netz im Vorrat: Rad-Knotenpunkte, Wander-Knotenpunkte, Radwege, Wanderwege, Loipen (lib/loipenVorrat), Übersicht Rad/Wandern je Kachel 1° (lib/bikeOverview) */
export type VorratKind = 'bike' | 'foot' | 'route' | 'hike' | 'loipe' | 'oroute' | 'ohike';
/** Dateiname einer Zelle im Vorrat: `bike/203_24.json` */
export const knotFile = (kind: VorratKind, k: string) => `${kind}/${k.replace(',', '_')}.json`;
/** Kachel (1°) einer Zelle – der Vorrat merkt je Kachel, ob sie vollständig gesammelt ist */
export const tileOf = (k: string) => {
  const [i, j] = k.split(',').map(Number);
  return `${Math.floor((i * SIZE) + 1e-9)},${Math.floor((j * SIZE) + 1e-9)}`;
};
/** Verzeichnis des Vorrats: je Netz die vollständig gesammelten Kacheln und die Zellen mit Daten (Zeitstempel ms);
 * Zelle einer gesammelten Kachel ohne Eintrag = dort kein Netz */
/** Zeitstempel einer Zelle negativ = Datei gepackt (`<netz>/<i>_<j>.json.gz`, osm.mjs) */
export type KnotPart = { tiles: Record<string, number>; cells: Record<string, number> };
export type KnotIndex = { v: 1; at: string; bike: KnotPart; foot: KnotPart; route?: KnotPart; hike?: KnotPart; loipe?: KnotPart; oroute?: KnotPart; ohike?: KnotPart };

/** Gibt es um (lat, lng) Knoten dieses Netzes? Prüft die Zelle und ihre Nachbarn (≈ ±25 km, Grenzgebiet zählt mit).
 * true = Daten da · false = alles gesammelt, nirgends ein Netz · undefined = (teils) nicht gesammelt, unbekannt */
export function knotsNear(part: KnotPart | undefined, lat: number, lng: number): boolean | undefined {
  if (!part) return undefined;
  const i0 = Math.floor(lat / SIZE), j0 = Math.floor(lng / SIZE);
  let unknown = false;
  for (let i = i0 - 1; i <= i0 + 1; i++)
    for (let j = j0 - 1; j <= j0 + 1; j++) {
      const k = `${i},${j}`;
      if (part.cells[k]) return true;
      if (!part.tiles[tileOf(k)]) unknown = true;
    }
  return unknown ? undefined : false;
}
