// Varianten unterwegs (Nutzer 27.12.: „Varianten unterwegs auf der Karte sehen und wechseln“): läuft man gerade auf einer anderen als der gewählten,
// ist ihre Abzweigung noch voraus, und was wird beim Wechsel aus dem Stand der Aufzeichnung? Rein, mit Test.
// Läuft je Standort-Punkt mit (lib/tracking); die Hülle (ios-shell/src/guide.ts) rechnet gesperrt mit derselben Regel.
import { moveCover } from './arrival';
import { matchRoute, type LatLng } from './geo';
import type { NavState } from './navigation';
import type { NavStop } from './navStops';
import { BACK_AT, offAt } from './rejoin';
import type { ActiveTour } from './store';
import { goneLimit } from './turnBack';

/** Weg der Etappe, der gerade nicht gewählt ist (ganze Etappe, nicht nur das andere Stück) */
export type SideLine = { id: string; points: LatLng[]; cumulative: number[] };
export type WayRun = {
  /** gilt für diese Linie */
  id: string;
  len: number;
  /** wohl auf diesem Weg … */
  way?: string;
  /** … seit (ms), kleinste und letzte Stelle darauf (m) */
  since?: number;
  low?: number;
  /** klar neben der Tour: seit (ms) und Zahl der Messungen */
  sure?: number;
  n?: number;
  /** „Rückgängig“: dieser Weg erst wieder, wenn man auf der Tour war */
  mute?: string;
};
type Fix = LatLng & { accuracy?: number | null; time: number };
type Line = { id: string; length: number };

/** so nah (m) am anderen Weg … */
const NEAR = 25;
/** … und so viel näher an ihm als an der Tour: an der Abzweigung laufen beide noch nebeneinander */
const CLEAR = 20;
/** klar neben der Tour so viele Messungen über so viele ms: ein GPS-Wackler zählt nie */
const FIXES = 3;
const SURE = 5000;
/** gröber (m) sagt eine Messung nicht, auf welchem Weg man ist */
const GROB = 50;
/** solange darf „vielleicht auf der Variante“ das „Umdrehen“ aufhalten; danach gilt es wie immer */
const HOLD = 60000;
/** … und ohne ein Stück voran nur so lange (falsche Richtung, Stehen) */
const START = 15000;
const MOVED = 10;

const runOn = (w: WayRun | undefined, l: Line): WayRun => (w && w.id === l.id && Math.abs(w.len - l.length) < 1 ? w : { id: l.id, len: l.length });

/**
 * Ein Standort-Punkt; `off` = Abstand zur Tour (m). `hit` = sicher auf diesem Weg (dort bei `along` m); `hold` = vielleicht, „Umdrehen“ wartet so lange.
 */
export function wayStep(was: WayRun | undefined, line: Line, sides: SideLine[], fix: Fix, off: number, o: { foot: boolean }): { state?: WayRun; hold: boolean; hit?: { id: string; along: number } } {
  const w = runOn(was, line), rest: WayRun = { id: w.id, len: w.len, ...(w.mute ? { mute: w.mute } : {}) };
  const keep = (s: WayRun) => (s.way || s.mute ? s : undefined);
  const holds = (at?: number) => w.since != null && fix.time - w.since < HOLD && (fix.time - w.since < START || (at ?? 0) - (w.low ?? 0) >= MOVED);
  if (off <= BACK_AT) return { hold: false };
  if ((fix.accuracy ?? 0) > GROB) return { state: keep(w), hold: !!w.way && holds(Infinity) };
  const limit = offAt(fix.accuracy), near = Math.max(NEAR, limit / 2);
  const spots = sides.filter((s) => s.id !== w.mute).flatMap((s) => {
    const m = matchRoute(fix, s.points, s.cumulative, s.id === w.way ? w.low : undefined);
    return m && m.distance <= near && off - m.distance >= CLEAR ? [{ id: s.id, at: m.along, off: m.distance }] : [];
  });
  // einmal auf einem Weg: der bleibt es, solange er passt (zwei Varianten beginnen oft gemeinsam)
  const spot = spots.find((s) => s.id === w.way) ?? spots.sort((a, b) => a.off - b.off)[0];
  if (!spot) return { state: keep(rest), hold: false };
  if (spot.id !== w.way) return { state: { ...rest, way: spot.id, since: fix.time, low: spot.at, ...(off > limit ? { sure: fix.time, n: 1 } : {}) }, hold: true };
  const low = Math.min(w.low ?? spot.at, spot.at);
  const s: WayRun = { ...w, low, ...(off > limit ? { sure: w.sure ?? fix.time, n: (w.n ?? 0) + 1 } : { sure: undefined, n: undefined }) };
  // vorwärts auf dem anderen Weg, klar neben der Tour, über mehrere Messungen
  if (s.sure != null && s.n! >= FIXES && fix.time - s.sure >= SURE && spot.at - low >= goneLimit(o.foot)) return { hold: true, hit: { id: spot.id, along: spot.at } };
  return { state: s, hold: holds(spot.at) };
}

/** Stelle auf `line` (m), an der `side` abzweigt; `null` = verläuft überall auf ihr */
export function forkAt(line: { points: LatLng[]; cumulative: number[] }, side: LatLng[]): number | null {
  const m = forks.get(line.points) ?? new WeakMap<LatLng[], number | null>();
  forks.set(line.points, m);
  let f = m.get(side);
  if (f === undefined) m.set(side, (f = findFork(line, side, NEAR)));
  return f;
}
const forks = new WeakMap<LatLng[], WeakMap<LatLng[], number | null>>();
function findFork(line: { points: LatLng[]; cumulative: number[] }, side: LatLng[], near: number): number | null {
  let at = 0;
  for (const p of side) {
    const m = matchRoute(p, line.points, line.cumulative, at);
    if (!m || m.distance > near) return at;
    at = m.along;
  }
  return null;
}
/** so weit (m) hinter der Abzweigung geht es noch dorthin zurück */
export const FORK_LATE = 50;
/** Abzweigung schon vorbei? */
export const forkGone = (fork: number | null, along: number | undefined) => fork != null && (along ?? 0) > fork + FORK_LATE;

/** Wegpunkte auf den neuen Weg umhängen: was am gemeinsamen Teil hängt, bleibt; der Rest fällt weg (sein Weg ging vom alten ab) */
export function keepStops(stops: NavStop[] | undefined, from: LatLng[], to: LatLng[]): NavStop[] | undefined {
  if (!stops?.length) return undefined;
  const close = (a: LatLng | undefined, b: LatLng | undefined) => !!a && !!b && Math.abs(a.lat - b.lat) < 1.5e-4 && Math.abs(a.lng - b.lng) < 1.5e-4 / Math.max(0.2, Math.cos((a.lat * Math.PI) / 180));
  const move = (i: number | undefined): number | null | undefined => {
    if (i == null || i < 0) return i;
    const p = from[i], j = i + to.length - from.length;
    if (close(p, to[i])) return i;
    if (close(p, to[j])) return j;
    const k = to.findIndex((q) => close(p, q));
    return k < 0 ? null : k;
  };
  const out: NavStop[] = [];
  let group: NavStop[] | null = [], prev = -1;
  stops.forEach((s, x) => {
    const at = move(s.at), leave = move(s.leave), join = move(s.join);
    if (at === null || leave === null || join === null || (at! >= 0 && at! < prev)) group = null;
    else if (group) (group.push({ ...s, at: at!, ...(leave != null ? { leave } : {}), ...(join != null ? { join } : {}) }), (prev = Math.max(prev, at!)));
    // Gruppe zu Ende: hier geht es zurück auf die Tour (bzw. ohne Angabe jeder Punkt für sich)
    const next = stops[x + 1];
    if (next && (next.chain || (s.leave != null && s.join == null) || (s.join == null && next.leave == null && next.join != null))) return;
    if (group) out.push(...group);
    group = [];
  });
  return out.length ? out : undefined;
}

/**
 * „Rückgängig“: Wegpunkte wie vor dem Umstellen (`before`). `kept` = davon mitgenommen, `cur` = jetzt da: was man seitdem entfernt hat, bleibt weg;
 * Geändertes und Neues kommt über `keepStops` mit zurück.
 */
export function undoStops(before: NavStop[] | undefined, kept: NavStop[] | undefined, cur: NavStop[] | undefined, from: LatLng[], to: LatLng[]): NavStop[] | undefined {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (same(kept ?? [], cur ?? [])) return before;
  const back = new Map((keepStops(cur, from, to) ?? []).map((s) => [s.id, s])), was = new Map((kept ?? []).map((s) => [s.id, s])), now = new Map((cur ?? []).map((s) => [s.id, s]));
  const out = (before ?? []).flatMap((s) => (!was.has(s.id) || same(was.get(s.id), now.get(s.id)) ? [s] : now.has(s.id) ? [back.get(s.id) ?? s] : []));
  for (const s of cur ?? []) {
    const b = back.get(s.id);
    if (!b || was.has(s.id)) continue;
    const i = out.findIndex((x) => x.at > b.at && !x.chain);
    out.splice(i < 0 ? out.length : i, 0, b);
  }
  return out.length ? out : undefined;
}

/**
 * Stand der laufenden Aufzeichnung auf den neuen Weg übertragen: bis zur Abzweigung (`fork`, m) sind beide gleich. `along` = Stelle auf dem neuen Weg.
 * Punkte, Strecke und Zeit gehören zur Aufzeichnung und bleiben unberührt.
 */
export function carryOver(tour: ActiveTour, nav: NavState, old: Line, next: Line, fork: number, along: number, here: LatLng | null): { tour: ActiveTour; nav: NavState } {
  const same = Math.min(fork, along), mine = <T extends { id: string; len: number }>(x: T | undefined) => (x && x.id === old.id && Math.abs(x.len - old.length) < 1 ? x : undefined);
  const missed = mine(tour.missed), turn = mine(tour.turn), gate = tour.gate?.routeId === old.id ? tour.gate : undefined;
  return {
    tour: {
      ...tour,
      way: undefined,
      walked: tour.walked && moveCover(tour.walked, next.id, old.length, next.length, same, along),
      missed: missed && { id: next.id, len: next.length, on: along, spans: missed.spans.filter(([, b]) => b <= same + 1), ...(missed.lines ? { lines: missed.lines } : {}) },
      // war man auf der Tour, dann jetzt auch auf dem neuen Weg: verlässt man ihn, gilt „Umdrehen“ wie immer
      turn: turn && turn.phase !== 'new' && here ? { id: next.id, len: next.length, phase: 'on', exit: here } : undefined,
      // von A nach B bleibt „schon weg gewesen“; bei mehreren Schleifen zählt das Ziel neu
      gate: gate && gate.legs.length <= 1 ? { ...gate, routeId: next.id, len: next.length, hits: 0, firstHit: undefined } : undefined,
      routeAt: tour.routeAt && { ...tour.routeAt, along },
      detour: undefined,
      leave: undefined,
    },
    nav: { status: 'on', along, peak: along, outsideCount: 0, ...(nav.approach ? { ...nav, along: 0, peak: 0 } : {}) },
  };
}
