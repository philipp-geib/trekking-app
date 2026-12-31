// Gesperrt dasselbe ansagen wie offen (Bau 29/25, Fähigkeit `guide`): was nur die Seite weiß, kommt mit {type:'guide'} (app/src/lib/guideShell.ts) – Abfahrten, Abzweigung
// oder nur Kurve, auf einem anderen Weg, Rückweg zur Tour. Gerechnet wird in src/guide.ts mit den Regeln der App. Ohne Telegramm (alte Seite): Kurven wie bisher, keine Abfahrten.
import { fallNow, fellMerge, fellRound, type Fall, type Fell } from '../../app/src/lib/descentRules';
import { cumulativeDistances, type LatLng } from '../../app/src/lib/geo';
import type { Blind } from '../../app/src/lib/leaveBlind';
import { rejoinGuide, type Rejoin } from '../../app/src/lib/rejoin';
import type { Spoken } from '../../app/src/lib/spoken';
import type { TurnBack } from '../../app/src/lib/turnBack';
import type { Bend, Guide } from '../../app/src/lib/turns';
import { wrongWayStep, type WrongWay } from '../../app/src/lib/wrongWay';

export type GuideMsg = {
  trip: string; route: string; len: number; voice: boolean; falls: Fall[]; ways: Record<string, Fall[]>; said: number[]; round?: number; first: number | null; t?: number;
  turns: [number, 0 | 1][]; leave: Blind | null; turn: TurnBack | null; back: Rejoin | null;
};

let msg: GuideMsg | null = null;
/** schon angesagte Abfahrten dieser Fahrt (hier und auf der Seite), erste Stelle auf der Tour */
let fell: Fell = { said: new Set(), at: 0 };
let first: number | null = null;
let wrong: WrongWay | null = null;
let was: number | null = null;

export function takeGuide(m: GuideMsg): boolean {
  if (!m?.trip || !Array.isArray(m.falls) || !Array.isArray(m.turns)) return false;
  if (msg?.trip !== m.trip) (fell = { said: new Set(), at: 0 }), (first = null), (wrong = null), (was = null);
  // was hier gesperrt gesagt wurde, weiß die Seite evtl. noch nicht → nur ergänzen
  fell = fellMerge(fell, { said: m.said ?? [], at: m.round });
  first = m.first ?? first;
  msg = m;
  return true;
}
export function clearGuide() {
  msg = null;
  fell = { said: new Set(), at: 0 };
  first = wrong = was = null;
}
/** Telegramm zu genau dieser Linie der Seite */
export const guideFor = (id: string, len: number) => (msg && msg.route === id && Math.abs(msg.len - len) < 1 ? msg : null);

/** Knicke mit „Abzweigung oder Kurve“ versehen */
export function markBends(bends: Bend[], m: GuideMsg | null): Bend[] {
  if (!m?.turns.length) return bends;
  const known = new Map(m.turns);
  return bends.map((b) => (known.has(b.along) ? { ...b, junction: known.get(b.along) === 1 } : b));
}

/** neue Runde: Abfahrten wieder ansagen */
export const fallsAgain = (time: number) => void (fell = fellRound(fell, time, time));

/** Abfahrt fällig? `way` = gesperrt gewählter Weg; offen (`speak` false) sagt und merkt es die Seite */
export function fallSay(m: GuideMsg, way: string | null, along: number, off: number, speed: number | null | undefined, fast: boolean, speak: boolean): Spoken | null {
  if (was != null && along < was - 200) wrong = null; // Runde bzw. Acht von vorn, kein Umdrehen
  wrong = wrongWayStep(wrong, (was = along), off <= 40, fast);
  if (wrong.on) return null;
  first ??= along;
  const f = speak ? fallNow((way == null ? m.falls : m.ways?.[way]) ?? [], fell.said, first, along, speed) : null;
  if (!f) return null;
  fell.said.add(f.key);
  return m.voice ? f.say : null;
}

/** Stand für die Seite beim Entsperren bzw. nach ihrem Neuladen */
export const guideReport = () => (msg ? { trip: msg.trip, said: [...fell.said], round: fell.at, first } : null);

/** Abzweigung auf dem Rückweg, kurz davor (wie hooks/useRejoin) */
export function backTurn(back: Rejoin, pos: LatLng, near: number): { key: string; guide: Guide } | null {
  const g = rejoinGuide(back, pos);
  return g && g.kind !== 'straight' && g.dist <= near ? { key: `back:${Math.round(back.length)}:${Math.round(g.along)}`, guide: g } : null;
}
/** Rückweg aus dem Telegramm: Längen selbst gerechnet */
export function backOf(b: Rejoin | null | undefined): Rejoin | null {
  if (!b || !Array.isArray(b.points) || b.points.length < 2) return null;
  const cumulative = cumulativeDistances(b.points);
  return { ...b, cumulative, length: cumulative[cumulative.length - 1] };
}
