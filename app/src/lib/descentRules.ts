// Ansage vor einer Abfahrt (Nutzer 30.12.), reiner Teil ohne Wegedaten: die Seite (hooks/useGuide) und die Hülle bei gesperrtem Handy (ios-shell/src/guide.ts)
// rechnen damit. Welche Abfahrten es gibt, weiß nur die Seite (lib/descentSay). Test spots.test.ts, shellSame.test.ts.
import { spokenDist, type Spoken } from './spoken';

/** was die Ansage von einer Stelle (lib/spots `Spot`) braucht */
export type Fall = { kind: string; rank: number; from: number; to: number; max?: number; straight?: boolean; avg?: number; hairpins?: number };

const LEAD_S = 30, LEAD_MIN = 200, LEAD_MAX = 600;
/** näher dran gehört der Blick auf die Straße */
const TOO_LATE = 60;
/** Start in der Abfahrt: so weit gerollt, bevor sie angesagt wird; danach ist es zu spät; so viel muss noch kommen (m) */
const ROLLED = 8, LATEST = 150, REST = 100;

/** `speed` in m/s, unbekannt oder im Stand: frühestens 200 m vorher */
export function descentAhead<T extends Fall>(list: T[], along: number, speed?: number | null): T | null {
  if (list.some((s) => along >= s.from && along <= s.to)) return null;
  const lead = Math.min(LEAD_MAX, Math.max(LEAD_MIN, (speed ?? 0) * LEAD_S));
  return list.find((s) => s.from - along >= TOO_LATE && s.from - along <= lead) ?? null;
}

/** Start oben am Pass (Nutzer 30.12.): wer in der Abfahrt oder zu dicht davor losfährt, hört sie einmal, sobald er rollt. `first` = erste Stelle auf der Tour */
export function descentStart<T extends Fall>(list: T[], first: number, along: number): T | null {
  if (along - first < ROLLED || along - first > LATEST) return null;
  return list.find((s) => first > s.from - TOO_LATE && s.to - along >= REST) ?? null;
}

/** „In 300 Metern kurvenreiche Abfahrt, 8 Kilometer. Vorsichtig fahren.“; `dist` null = schon am Losfahren: „Kurvenreiche Abfahrt, …“ mit der Länge ab `at` */
export function sayDescent(dist: number | null, s: Fall, at = s.from): Spoken {
  const m = s.to - Math.max(at, s.from), len = m >= 3000 ? Math.round(m / 1000) * 1000 : m, winding = s.kind === 'winding';
  const up = (x: string) => x[0].toUpperCase() + x.slice(1), lead = (x: string, words: string) => (dist == null ? up(words) : `${x}${words}`);
  return {
    de: `${lead(`In ${dist == null ? '' : spokenDist(dist, false)} `, winding ? `${s.straight ? 'lange, ' : ''}${s.max ? 'steile, ' : ''}${s.straight ? '' : 'kurvenreiche '}Abfahrt`.replace(', Abfahrt', ' Abfahrt') : `steil bergab, bis ${s.max} Prozent`)}, ${spokenDist(len, false, false)}. ${s.rank ? 'Vorsichtig' : 'Langsam'} fahren.`,
    en: `${lead(`In ${dist == null ? '' : spokenDist(dist, true)}, `, winding ? `${s.straight ? 'long, ' : ''}${s.max ? 'steep, ' : ''}${s.straight ? '' : 'winding '}descent`.replace(', descent', ' descent') : `steep downhill, up to ${s.max} percent`)}, ${spokenDist(len, true)}. Ride ${s.rank ? 'carefully' : 'slowly'}.`,
  };
}

/** Was jetzt fällig ist: erst die Abfahrt voraus, sonst die, in der man losgefahren ist. Schon Gesagtes (`said`, Stelle `fallKey`) kommt nicht noch einmal. */
export function fallNow(list: Fall[], said: ReadonlySet<number>, first: number, along: number, speed?: number | null): { key: number; say: Spoken } | null {
  const ahead = descentAhead(list, along, speed);
  if (ahead && !said.has(fallKey(ahead))) return { key: fallKey(ahead), say: sayDescent(ahead.from - along, ahead) };
  const top = descentStart(list, first, along);
  return top && !said.has(fallKey(top)) ? { key: fallKey(top), say: sayDescent(null, top, along) } : null;
}
export const fallKey = (s: Fall) => Math.round(s.from);

/** schon angesagte Abfahrten, `at` = Beginn der Runde (ms, 0 = erste). Seite und Hülle führen je einen Stand und gleichen ihn ab. */
export type Fell = { said: Set<number>; at: number };
/** so nah beieinander (ms) erkennen beide dieselbe neue Runde */
const SAME_ROUND = 60_000;
/** Neue Runde, seit `since` (ms) nicht nachgesehen: wieder ansagen – außer der andere hat sie schon gezählt */
export const fellRound = (f: Fell, since: number, now: number): Fell => (f.at && f.at >= since - SAME_ROUND ? f : { said: new Set(), at: now });
/** Stand des anderen übernehmen: neuere Runde ersetzt, ältere zählt nicht, dieselbe ergänzt */
export function fellMerge(f: Fell, o: { said: number[]; at?: number }): Fell {
  const at = o.at ?? 0;
  if (at < f.at - SAME_ROUND) return f;
  return { said: new Set(at > f.at + SAME_ROUND ? o.said : [...f.said, ...o.said]), at: Math.max(at, f.at) };
}
