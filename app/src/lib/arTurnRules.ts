// AR: Abbiegen erkennen, wenn das GPS hinterherhinkt (Nutzer 19.12., Stadt zu Fuß: stand an der Ecke, Kachel „24 m“, Bodenpfeil mitten auf dem Gehweg).
// Die Ecken-Regel in arTrack greift nur im geschätzten Fehler (~15 m) – das iPhone meldet „5 m“ und liegt in der Stadt 15–25 m zurück.
// Hier: geht man mehrere Schritte am Stück in die Richtung NACH der nächsten Ecke (bis 30 m voraus) und nicht mehr in die davor,
// ist man abgebogen → Stelle an die Ecke + das dort schon Gegangene. Je weiter die Ecke laut Stelle weg ist, desto mehr Schritte braucht es
// (Straße überqueren soll nicht zählen). War es doch keine Abbiegung (danach wieder in der alten Richtung), zurück an die alte Stelle.
// Reine Rechnung, ohne React/Netz. Nur Schritte (zu Fuß).
import { wrap180 } from './geo';
import type { Corner, Line, Trk } from './arTrack';

/** so weit voraus (m) darf die Ecke laut Stelle noch liegen */
export const TURN_REACH = 30;
/** mindestens so weit (m) in die neue Richtung gegangen */
export const TURN_MIN = 4;
/** … bzw. dieser Anteil des Abstands zur Ecke (24 m weg → 8,4 m) */
export const TURN_SHARE = 0.35;
/** so weit (m) wieder in der alten Richtung → kein Abbiegen gewesen */
export const TURN_UNDO = 4;

const diff = (a: number, b: number) => Math.abs(wrap180(a - b));
/** geht klar in Richtung `to` und klar nicht in Richtung `not` (mit Richtungssinn) */
const goes = (h: number, to: number, not: number) => diff(h, to) < 30 && diff(h, not) > 50;

/** Ein Schritt vor der Ecken-Regel: sammelt Schritte in die neue Richtung, springt bei genug davon hinter die Ecke. */
export function turnStep(trk: Trk, len: number, heading: number | null | undefined, corners: Corner[], total: number): Trk {
  if (heading == null || !corners.length) return trk;
  const c = corners.find((x) => x.at > trk.s + 0.5);
  if (!c || c.at - trk.s > TURN_REACH) return trk.turn ? { ...trk, turn: undefined } : trk;
  if (goes(heading, c.inDir, c.outDir)) return trk.turn ? { ...trk, turn: undefined } : trk;
  if (!goes(heading, c.outDir, c.inDir)) return trk; // mitten in der Drehung: weder noch
  const walked = (trk.turn?.at === c.at ? trk.turn.walked : 0) + len;
  if (walked < Math.max(TURN_MIN, TURN_SHARE * (c.at - trk.s))) return { ...trk, turn: { at: c.at, walked } };
  const after = corners.find((x) => x.at > c.at + 0.5)?.at ?? total;
  const s = Math.min(c.at + walked, Math.max(c.at + 1, after - 1), total);
  // Schrittlänge hier nicht lernen: der Abstand war GPS-Fehler, kein Schrittfehler
  return { ...trk, s, P: Math.min(trk.P, 6), walked: 0, mark: c.at, turn: undefined, jump: { from: trk.s, at: c.at, back: 0 } };
}

/** Nach der Ecken-Regel: nach einem Sprung wieder in der alten Richtung unterwegs → Sprung zurücknehmen. */
export function turnUndo(trk: Trk, len: number, heading: number | null | undefined, corners: Corner[]): Trk {
  const j = trk.jump;
  if (!j) return trk;
  if (trk.s > j.at + 15 || trk.s < j.at - 8) return { ...trk, jump: undefined };
  const c = corners.find((x) => x.at === j.at);
  if (heading == null || !c || trk.s > j.at + 1 || !goes(heading, c.inDir, c.outDir)) return trk;
  // gleich danach biegt die Tour wieder in diese Richtung (Links-Rechts-Versatz): dann ist man einfach weitergegangen
  if (corners.some((x) => x.at > j.at + 0.5 && x.at < j.at + TURN_REACH && diff(heading, x.outDir) < 30)) return trk;
  const back = j.back + len;
  if (back < TURN_UNDO) return { ...trk, jump: { ...j, back } };
  return { ...trk, s: Math.min(j.at - 0.5, j.from + back), P: Math.max(trk.P, 100), walked: 0, mark: undefined, jump: undefined };
}

const RAD = Math.PI / 180;
/**
 * Knicke auf den echten Eckpunkt der Tour legen: `findBends` rastert auf 5 m, der Knick liegt bis 2,5 m neben der Ecke. Lag er davor, stand die
 * Stelle nach dem Sprung „hinter die Ecke“ noch auf dem alten Stück – Schritte in die neue Richtung zählten nicht (blieb an der Ecke hängen),
 * und Meter/Bodenpfeil bezogen sich auf eine Stelle neben dem Knick des Bands. Ohne klaren Eckpunkt (runde Kurve) bleibt der Knick.
 */
export function snapBends<B extends { along: number }>(l: Line, bends: B[], within = 4): B[] {
  const c = l.cumulative, p = l.points;
  const dir = (i: number) => Math.atan2((p[i + 1].lng - p[i].lng) * Math.cos(p[i].lat * RAD), p[i + 1].lat - p[i].lat) / RAD;
  return bends.map((b) => {
    let best = b.along, bestTurn = 15;
    for (let i = 1; i < p.length - 1; i++) {
      if (c[i] < b.along - within) continue;
      if (c[i] > b.along + within) break;
      if (c[i] - c[i - 1] < 0.5 || c[i + 1] - c[i] < 0.5) continue;
      const t = Math.abs(wrap180(dir(i) - dir(i - 1)));
      if (t > bestTurn) { bestTurn = t; best = c[i]; }
    }
    return best === b.along ? b : { ...b, along: best };
  });
}
