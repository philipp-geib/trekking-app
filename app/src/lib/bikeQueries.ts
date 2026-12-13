// Overpass-Abfragen der Radwege/Knotenpunkte je Rasterzelle (0,25°). Ohne Laufzeit-Importe: auch die Sammel-Aktion
// (scripts/knoten/sammeln.mjs, Node mit --experimental-strip-types) nutzt sie, damit Vorrat und App dasselbe Format haben.

/** Zellgröße in Grad (wie lib/geoCells `cellKey`) */
export const SIZE = 0.25;
/** Orte bzw. Knoten etwas über die Zelle hinaus (Abschnittsenden an der Kante) */
export const PAD = 0.02;

const boxOf = (k: string, pad = 0) => {
  const [i, j] = k.split(',').map(Number);
  return [i * SIZE - pad, j * SIZE - pad, (i + 1) * SIZE + pad, (j + 1) * SIZE + pad].map((v) => v.toFixed(4)).join(',');
};
const roles = (b: string) => ['""', '"forward"', '"main"'].map((role) => `way(r.r:${role})(${b});`).join('');

/** Radrouten ohne Knotenpunkt-Netze (auch für die Kachel-Übersicht der Sammel-Aktion) */
export const BIKE_RELS = `rel["route"="bicycle"]["network"~"^(icn|ncn|rcn)$"]["network:type"!="node_network"]`;

/** Abfrage einer Zelle: Radrouten (ohne Knotenpunkt-Netze) mit ihren Wegen in der Zelle, danach Orte; Zählung = Antwort vollständig */
export function bikeQuery(k: string): string {
  const b = boxOf(k);
  return (
    `[out:json][timeout:50];${BIKE_RELS}(${b})->.rs;.rs out count;` +
    `foreach.rs->.r(.r out tags;(${roles(b)});out geom;);node["place"~"^(city|town|village)$"](${boxOf(k, PAD)});out tags;`
  );
}

/** Abfrage einer Zelle des Knotenpunkt-Netzes (Rad bzw. Wandern): Zählung (leere Zelle ≠ kaputte Antwort), je Verbindung ihre Wege, dann Knoten mit Nummer */
export function knotQuery(k: string, foot = false): string {
  const b = boxOf(k);
  return (
    `[out:json][timeout:60];rel["route"="${foot ? 'hiking' : 'bicycle'}"]["network:type"="node_network"](${b})->.rs;.rs out count;` +
    `foreach.rs->.r(.r out ids;(${roles(b)});out geom;);node["${foot ? 'rwn_ref' : 'rcn_ref'}"](${boxOf(k, PAD)});out;`
  );
}

/** Vorrat der Knotenpunkte und Radwege (Supabase Storage, Bucket `knoten`, von der Aktion „Knotenpunkte sammeln“) */
export const KNOT_BUCKET = 'knoten';
/** Netz im Vorrat: Rad-Knotenpunkte, Wander-Knotenpunkte, Radwege */
export type VorratKind = 'bike' | 'foot' | 'route';
/** Dateiname einer Zelle im Vorrat: `bike/203_24.json` */
export const knotFile = (kind: VorratKind, k: string) => `${kind}/${k.replace(',', '_')}.json`;
/** Kachel (1°) einer Zelle – der Vorrat merkt je Kachel, ob sie vollständig gesammelt ist */
export const tileOf = (k: string) => {
  const [i, j] = k.split(',').map(Number);
  return `${Math.floor((i * SIZE) + 1e-9)},${Math.floor((j * SIZE) + 1e-9)}`;
};
/** Verzeichnis des Vorrats: je Netz die vollständig gesammelten Kacheln und die Zellen mit Daten (Zeitstempel ms);
 * Zelle einer gesammelten Kachel ohne Eintrag = dort kein Netz */
export type KnotPart = { tiles: Record<string, number>; cells: Record<string, number> };
export type KnotIndex = { v: 1; at: string; bike: KnotPart; foot: KnotPart; route?: KnotPart };
