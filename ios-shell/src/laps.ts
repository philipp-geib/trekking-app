// Runden bei gesperrtem Bildschirm (Nutzer 25.12.): dieselbe Rechnung wie die Web-App (app/src/lib/lapRules.ts). Die Seite schickt ihren Stand mit
// jedem Punkt ({type:'km', lap}), hier wird bei jeder Messung mitgezählt und im Hintergrund die Rundenzeit angesagt. Nach dem Entsperren spielt die
// Seite die Punkte ohne Ansagen nach und kommt auf denselben Stand.
import { goalReached, lapGoalOf, lapSay, lapStart, timeCall, type LapGoal } from '../../app/src/lib/lapGoal';
import { lapStep, type LapLine, type LapRec, type LapRun } from '../../app/src/lib/lapRules';
import type { Loc } from './location';

export type LapMsg = { voice: boolean; en: boolean; short: boolean; run: LapRun; laps: LapRec[]; /** Rundenziel; fehlt = nur zählen */ goal?: LapGoal | null; /** Ziel schon erreicht */ done?: boolean };

let lap: LapMsg | null = null;
let paused = false;

export function setLap(m: LapMsg | null | undefined) {
  if (!m?.run) return void (lap = null);
  // Stand der Seite älter als der hier weitergezählte (Punkte werden gerade nachgespielt)
  if (lap && lap.run.key === m.run.key && (lap.run.t ?? 0) > (m.run.t ?? 0)) return;
  lap = m;
}
export const lapPause = (p: boolean) => {
  paused = p;
};
export const clearLap = () => {
  lap = null;
};
/** Rundenziel gesetzt: „Ziel erreicht“ erst nach der letzten Runde */
export const lapGoalOn = () => !!lapGoalOf(lap?.goal);
/** Schon mindestens eine Runde fertig */
export const lapping = () => !!lap?.laps.length;

/** Neue Messung: `say` = Ansage (nur im Hintergrund sprechen), `restart` = Führung ab hier von vorn (m ab Start) */
export function lapFix(l: Loc, line: LapLine, along: number, off: number, home: boolean): { say?: string; en: boolean; restart?: number } | null {
  if (!lap || paused) return null;
  const r = lapStep(lap.run, { lat: l.coords.latitude, lng: l.coords.longitude, time: l.timestamp, accuracy: l.coords.accuracy }, line, along, off, home);
  const laps = r.lap ? [...lap.laps, r.lap] : lap.laps;
  const { goal, done: was, short, run } = lap;
  const done = !was && !!r.lap && goalReached(goal, laps);
  const text = r.lap ? lapSay(laps, goal ? !!lapGoalOf(goal) : short, short, was ? undefined : goal, done) : was ? null : timeCall(goal, lapStart(run, lap.laps), run.t, l.timestamp);
  lap = { ...lap, run: r.run, laps, done: was || done };
  const s = lap.voice ? text : null;
  return { en: lap.en, ...(s ? { say: lap.en ? s.en : s.de } : {}), ...(r.restart != null ? { restart: r.restart } : {}) };
}
