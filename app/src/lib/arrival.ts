// Am Ziel angekommen: Aufzeichnung läuft einfach weiter, ohne Pop-up (Nutzer 14.12.; vorher Frage „Am Ziel beenden“ – wirkte wie Pause,
// Kürzen geht danach auf der Tour-Seite). `state` 'ask' nur noch in alten Sitzungen.
import { ROUND_AT } from './arriveGate';
import { distance } from './geo';
import { isFoot, type Sport } from './sport';
import type { TrackPoint } from './types';

/** `routeId`: Etappe (RouteData.id), je Ziel einmal fragen */
/** `len` = Länge der Linie beim Ankommen: wird der Weg unterwegs neu berechnet (Kennung bleibt), gilt die Ankunft nicht mehr */
export type Arrival = { at: number; routeId: string; state: 'ask' | 'keep'; len?: number };

/** Ankunft gehört zu dieser Linie (Nutzer 15.12.: Ziel erreicht, Weg zurück neu berechnet → Stelle klebte am Ende der neuen Linie, „Umdrehen“). */
export function arrivedOn(arrival: Arrival | undefined, route: { id: string; length: number }): boolean {
  return !!arrival && arrival.routeId === route.id && (arrival.len == null || Math.abs(arrival.len - route.length) < 1);
}

export { ROUND_AT };

/**
 * Führung am Ziel zu Ende? (Nutzer 14.12.) Tour von A nach B angekommen und weiter aufgezeichnet (noch ein Stück weiter, dort beenden):
 * kein „Zurück zur Tour“, keine Abseits-Warnungen mehr. Rundtour: führt weiter zum Ziel zurück (Rückweg rechnet zum Ende der Tour).
 */
export function guideDone(route: { id: string; length: number; points: { lat: number; lng: number }[] }, arrival: Arrival | undefined): boolean {
  if (!arrivedOn(arrival, route) || route.points.length < 2) return false;
  return distance(route.points[0], route.points[route.points.length - 1]) > ROUND_AT;
}

/** Tour, nach der gerade geführt wird: nach der Ankunft (A → B, weiter aufgezeichnet) keine mehr (Nutzer 15.12.: „wie ohne Tour“ –
 *  Profil wächst mit der Spur, Werte ohne Tour, keine Ankunftszeit/Abbiegungen). Die Linie bleibt auf der Karte. Liefert das Objekt selbst (Selektor). */
export function guideRoute<R extends { id: string; length: number; points: { lat: number; lng: number }[] }>(route: R | null, tour: { arrival?: Arrival } | null): R | null {
  return route && tour && guideDone(route, tour.arrival) ? null : route;
}

/** Radius ums Ziel (m) */
export const arriveRadius = (sport: Sport) => (isFoot(sport) ? 40 : 80);

/** Abgedeckte Abschnitte der Etappe – sagt nur noch, ob abgekürzt wurde (keine Bestzeit). Für die Ankunft zählt lib/arriveGate (Nutzer 25.12.: keine Prozent-Regel). */
export type Cover = { id: string; bins: number[] };
/** weniger abgelaufen = abgekürzt */
export const CUT_BELOW = 0.8;

/** Abschnittslänge (m): ~100 Abschnitte, mind. 50 m */
const binSize = (length: number) => Math.max(50, length / 100);
const binCount = (length: number) => Math.max(1, Math.ceil(length / binSize(length)));

/** Stelle `along` als abgelaufen merken; ohne Sprung (≤ 3 Abschnitte) seit `prev` auch die dazwischen.
 *  Nur nah an der Tour (`off` ≤ 2 × Zielradius). Gibt dasselbe Objekt zurück, wenn sich nichts ändert. */
export function markCover(c: Cover | undefined, id: string, length: number, along: number | undefined, prev: number | undefined, off: number | undefined, sport: Sport): Cover {
  const cur = c?.id === id ? c : { id, bins: [] };
  if (!(length > 0) || along == null || !((off ?? Infinity) <= 2 * arriveRadius(sport))) return cur;
  const size = binSize(length), last = binCount(length) - 1;
  const at = Math.min(last, Math.floor(along / size));
  let from = at;
  if (prev != null) {
    const p = Math.min(last, Math.floor(prev / size));
    if (p < at && at - p <= 3) from = p;
  }
  const add: number[] = [];
  for (let i = from; i <= at; i++) if (!cur.bins.includes(i)) add.push(i);
  return add.length ? { id, bins: [...cur.bins, ...add] } : cur;
}

/** Abgedeckter Anteil 0–1 */
export const coverShare = (c: Cover | undefined, id: string, length: number) => (c?.id === id && length > 0 ? c.bins.length / binCount(length) : 0);

/** Ziel der Etappe verschoben („Weiterfahren“): dieselben Meter auf der neuen Länge. */
export function rebaseCover(c: Cover | undefined, id: string, was: number, now: number): Cover | undefined {
  if (!c || c.id !== id || !(was > 0) || !(now > 0)) return c;
  const a = binSize(was), b = binSize(now), end = binCount(now) - 1, bins = new Set<number>();
  // Mitte und beide Ränder: aus wenigen langen Abschnitten werden viele kurze und umgekehrt
  for (const i of c.bins) for (let m = i * a; m < Math.min((i + 1) * a, was); m += Math.min(a, b) / 2) if (m < now) bins.add(Math.min(end, Math.floor(m / b)));
  return { id, bins: [...bins].sort((x, y) => x - y) };
}

/** Hauptweg | Variante unterwegs gewechselt (lib/wayRide): bis `same` (m) ist der Weg derselbe, von dort bis `along` ist man den neuen schon gegangen */
export function moveCover(c: Cover, id: string, from: number, to: number, same: number, along: number): Cover {
  const size = binSize(to), old = binSize(from), bins: number[] = [];
  for (let i = 0; i < binCount(to) && i * size <= along; i++) if ((i + 0.5) * size > same || c.bins.includes(Math.floor(((i + 0.5) * size) / old))) bins.push(i);
  return { id, bins };
}

/** Punkte bis zur Ankunft (mind. 2) */
export function cutPoints(points: TrackPoint[], at: number) {
  const keep = points.filter((p) => p.time <= at);
  return keep.length >= 2 ? keep : points;
}

/** Was beim Schnitt wegfällt: Meter und ms */
export function cutLoss(points: TrackPoint[], at: number, now = Date.now()) {
  let meters = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].time <= at || points[i].seg) continue;
    meters += distance(points[i - 1], points[i]);
  }
  return { meters, ms: Math.max(0, now - at) };
}

/** Fast nichts fällt weg → ohne Rückfrage schneiden */
export const smallLoss = (l: { meters: number; ms: number }) => l.meters < 50 && l.ms < 60000;
