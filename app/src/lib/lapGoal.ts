// Rundenziel (Nutzer 25.12.: „beim Starten fragen, wie viele Runden, oder das vorher einstellen … nicht am Ziel angekommen, erst nach 50 Runden. Dann auch
// sagen Hälfte geschafft“; 24-Stunden-Rennen zählen Zeit statt Runden). Rein – App (lib/tracking) und Hülle (ios-shell src/laps.ts) rechnen gleich.
// Die Zeit läuft wie beim Rennen: ab der ersten Runde, Pausen und Boxenstopps zählen mit; Schluss ist die Runde, in der sie um ist.
import type { LatLng } from './geo';
import { isLapLine, isShortLap, lapCall, type LapRec, type LapRun } from './lapRules';
import { sayFinish, type Spoken } from './spoken';
import type { Sport } from './sport';

/** `n` Runden, `h` Stunden oder keins von beiden = offen (nur zählen) */
export type LapGoal = { n?: number; h?: number };
export const HOUR = 3600000;

/** Ziel, das die Ankunft bestimmt: eine Runde = gewöhnliche Tour */
export const lapGoalOf = (g: LapGoal | null | undefined): LapGoal | undefined => (g && g.n !== 1 ? g : undefined);
/** Rundenzeiten ab der ersten Runde statt „Ziel erreicht“ */
export const lapMode = (r: { points: LatLng[]; length: number } | null | undefined, sport: Sport | undefined, g: LapGoal | null | undefined): boolean =>
  isLapLine(r) && (g ? !!lapGoalOf(g) : isShortLap(r, sport));

export const goalLabel = (g: LapGoal) => (g.n ? `${g.n} ${g.n === 1 ? 'Runde' : 'Runden'}` : g.h ? `${g.h} ${g.h === 1 ? 'Stunde' : 'Stunden'}` : 'Offen');

/** Beginn der ersten Runde (ms) */
export const lapStart = (run: LapRun | null | undefined, laps: LapRec[] | undefined): number | undefined => laps?.[0]?.a ?? run?.from;

/** Genau mit der letzten Runde am Ziel? (danach nicht noch einmal, auch nicht nach „Tour fortsetzen“) */
export function goalReached(g: LapGoal | null | undefined, laps: LapRec[]): boolean {
  const last = laps[laps.length - 1];
  if (!g || !last) return false;
  if (g.n) return laps.length === g.n;
  const over = (l: LapRec | undefined) => !!l && l.b - laps[0].a >= g.h! * HOUR;
  return !!g.h && over(last) && !over(laps[laps.length - 2]);
}

const plus = (a: Spoken | null, b: Spoken): Spoken => (a ? { de: `${a.de} ${b.de}`, en: `${a.en} ${b.en}` } : b);

/** Wie viele noch: lange Runde jedes Mal, kurze nur Hälfte, noch 5, letzte (sonst redet er alle zwei Minuten) */
function leftCall(n: number, done: number, short: boolean): Spoken | null {
  const left = n - done;
  if (left === 1) return { de: 'Letzte Runde.', en: 'Last lap.' };
  const half = n >= 4 && done * 2 >= n && (done - 1) * 2 < n;
  const rest = { de: `Noch ${left} Runden.`, en: `${left} laps to go.` };
  if (half) return plus({ de: 'Hälfte geschafft.', en: 'Halfway there.' }, rest);
  return !short || (left === 5 && n >= 10) ? rest : null;
}

/** Ansage am Strich: Rundenzeit, dahinter der Stand zum Ziel. `mode` = Rundenzeiten (lapMode), `goal` nur, solange es offen ist, `done` = gerade geschafft */
export function lapSay(laps: LapRec[], mode: boolean, short: boolean, goal: LapGoal | null | undefined, done: boolean): Spoken | null {
  const time = lapCall(laps, mode);
  if (done) return plus(time, sayFinish(null));
  const left = goal?.n && goal.n > laps.length ? leftCall(goal.n, laps.length, short) : null;
  return left ? plus(time, left) : time;
}

/** Zeitziel: Hälfte, letzte Stunde (ab 3 h), um. `was`/`now` = vorige und diese Messung */
export function timeCall(g: LapGoal | null | undefined, t0: number | undefined, was: number | undefined, now: number): Spoken | null {
  if (!g?.h || t0 == null || was == null) return null;
  const all = g.h * HOUR, over = (at: number) => was - t0 < at && now - t0 >= at;
  if (over(all)) return { de: 'Zeit ist um. Diese Runde noch zu Ende.', en: 'Time is up. Finish this lap.' };
  if (g.h >= 3 && over(all - HOUR)) return { de: 'Letzte Stunde.', en: 'Last hour.' };
  if (over(all / 2)) return { de: 'Hälfte der Zeit geschafft.', en: 'Half of the time done.' };
  return null;
}
