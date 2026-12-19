// Geführte Einheit bei gesperrtem Bildschirm (app/src/lib/workoutGuideRules.ts): die Web-App schickt den Zeitplan ihrer Ansagen
// ({type:'workout', cues:[{at, text}]}, Zeiten als Uhrzeit in ms), hier wird im Hintergrund gesprochen – ein Zeitgeber genau zur nächsten
// Ansage (läuft, solange die Aufzeichnung die App wach hält) und zur Sicherheit bei jedem Standort-Punkt. Im Vordergrund spricht die Seite.
import { AppState } from 'react-native';
import { sayInBackground } from './guide';

type Cue = { at: number; text: string };
export type WorkoutMsg = { cues?: Cue[]; en?: boolean };

/** Älter als das wird nicht nachgeholt (wie STALE_MS der Seite) */
const STALE = 20000;
let cues: Cue[] = [];
let en = false;
let told = 0;
let paused = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function plan() {
  clearTimeout(timer);
  if (paused) return;
  const now = Date.now();
  const next = cues.find((c) => c.at > now);
  if (next) timer = setTimeout(workoutBackground, Math.max(250, next.at - now + 30));
}

/** Zeitplan aus der Web-App (leer = keine Einheit bzw. Ansagen aus) */
export function setWorkout(m: WorkoutMsg) {
  cues = Array.isArray(m?.cues) ? m.cues.filter((c) => c && Number.isFinite(c.at) && typeof c.text === 'string').sort((a, b) => a.at - b.at) : [];
  en = !!m?.en;
  told = Date.now();
  plan();
}

/** Tour pausiert: die Uhr der Einheit steht – nichts ansagen (nach dem Fortsetzen schickt die Seite den Plan neu) */
export function workoutPaused(p: boolean) {
  paused = p;
  plan();
}

export function clearWorkout() {
  cues = [];
  clearTimeout(timer);
}

/** Fällige Ansage sprechen – nur, wenn die App nicht offen ist (sonst spricht die Seite). */
export function workoutBackground() {
  const now = Date.now();
  if (cues.length && !paused && AppState.currentState !== 'active') {
    let hit: Cue | null = null;
    for (const c of cues) if (c.at > told && c.at <= now && now - c.at <= STALE) hit = c;
    if (hit) sayInBackground(hit.text, en);
  }
  told = now;
  plan();
}
