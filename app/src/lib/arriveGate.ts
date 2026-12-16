// Ankunft robust erkennen (Nutzer 16.12.: Live-Aktivität meldete „Ziel erreicht“ nach 1 s / 2 m – Rundtour, erste Stelle am Tour-Ende).
// Rein (ohne React/Netz), genutzt von der App (lib/tracking) und der Hülle (ios-shell src/guide.ts → Live-Aktivität, Ansage).
// „Ziel erreicht“ nur, wenn ALLES gilt, mehrere Messungen und Sekunden am Stück:
//  a) Fortschritt auf der Tour ≥ 90 %  b) im Ankunftsradius (Rest entlang der Tour, Luftlinie zum Ziel, Abstand zur Linie)
//  c) Rundtour: Startbereich vorher einmal verlassen  d) nicht in den ersten Sekunden nach dem Start.
import { distance, type LatLng } from './geo';

export const ARRIVE = {
  progress: 0.9,
  /** nach dem Start so lange (ms) keine Ankunft */
  quietMs: 30000,
  /** so viele Messungen … */
  fixes: 3,
  /** … über so viele ms am Stück */
  holdMs: 5000,
  /** Start nah am Ziel (m) = Rundtour */
  loopAt: 200,
};

export type ArriveGate = { routeId: string; startedAt: number; leftStart: boolean; hits: number; firstHit?: number; arrived: boolean };

export const newGate = (routeId: string, startedAt: number): ArriveGate => ({ routeId, startedAt, leftStart: false, hits: 0, arrived: false });

export type ArriveFix = LatLng & { time: number; accuracy?: number | null };
type Line = { id: string; length: number; points: LatLng[] };

/**
 * Nächste Messung. `along` = Stelle auf der Tour (projiziert), `off` = Abstand zur Linie, `radius` = Ankunftsradius (m),
 * `walked` = Tour nachweislich abgelaufen (App: Abdeckung, lib/arrival) – zählt bei Runden wie „Start verlassen“ (z. B. nach Neustart der App).
 * Gibt dasselbe Objekt zurück, wenn sich nichts ändert; einmal angekommen bleibt `arrived`.
 */
export function arriveStep(g: ArriveGate, fix: ArriveFix, route: Line, along: number | undefined, off: number | undefined, radius: number, walked = false): ArriveGate {
  if (g.arrived || route.points.length < 2 || !(route.length > 0)) return g;
  const start = route.points[0], end = route.points[route.points.length - 1];
  const loop = distance(start, end) <= ARRIVE.loopAt;
  const exact = fix.accuracy == null || fix.accuracy <= Math.max(50, radius);
  // Startbereich verlassen: nur mit genauer Messung (ein Ausreißer zählt nicht)
  const leftStart = g.leftStart || walked || (exact && distance(fix, start) > Math.max(2 * radius, 100));
  const ok =
    exact &&
    along != null &&
    fix.time - g.startedAt >= ARRIVE.quietMs &&
    along / route.length >= ARRIVE.progress &&
    route.length - along <= radius &&
    distance(fix, end) <= radius &&
    (off ?? Infinity) <= radius &&
    (!loop || leftStart);
  if (!ok) return g.hits || leftStart !== g.leftStart ? { ...g, leftStart, hits: 0, firstHit: undefined } : g;
  const firstHit = g.firstHit ?? fix.time;
  const hits = g.hits + 1;
  return { ...g, leftStart, hits, firstHit, arrived: hits >= ARRIVE.fixes && fix.time - firstHit >= ARRIVE.holdMs };
}
