// Geführte Einheit bei gesperrtem Bildschirm (app/src/lib/workoutGuideRules.ts): die Web-App schickt den Zeitplan ihrer Ansagen
// ({type:'workout', cues:[{at, text}]}, Zeiten als Uhrzeit in ms), hier wird im Hintergrund gesprochen – ein Zeitgeber genau zur nächsten
// Ansage (läuft, solange die Aufzeichnung die App wach hält) und zur Sicherheit bei jedem Standort-Punkt. Im Vordergrund spricht die Seite.
//
// Einheit + Strecke (Bau 25/21, Fähigkeit `sessionGuide`): die Seite schickt dazu den Plan der Ansagen (`coach`) – hier laufen dieselben Regeln
// wie in der Seite (app/src/lib/sessionCoachRules.ts) je Standort-Punkt: Anstiege passend zum Schritt, Abfahrt, Strecke, eigenes Tempo.
// Abbiegen (src/guide.ts) geht vor: es läuft je Punkt zuerst, der Coach hält danach Abstand. Stehen hält die Uhr der Einheit an (gleiche
// Rechnung aus Ort und Zeit wie in der Seite) – die Schritt-Ansagen verschieben sich um die gestandene Zeit.
import { AppState } from 'react-native';
import { guideOn, lastSaidAt, sayInBackground } from './guide';
import type { Loc } from './location';
import { coachNext, coachSee, coachSkip, coachSpoke, eleOn, gradeAt, newCoach, newStand, standStep, stillAt, type CoachPlan, type Stand } from '../../app/src/lib/sessionCoachRules';

type Cue = { at: number; text: string };
/** `base` = Uhrzeit, zu der die Einheit ohne Stehen bei 0 stünde (Start + Pausen von Hand), `stood` = bisher gestandene Zeit */
type CoachMsg = { id: string; plan: CoachPlan; base: number; stood: number; routeId?: string; profile?: { cumulative: number[]; ele: (number | null)[] } };
export type WorkoutMsg = { cues?: Cue[]; en?: boolean; coach?: CoachMsg | null };

/** Älter als das wird nicht nachgeholt (wie STALE_MS der Seite) */
const STALE = 20000;
let cues: Cue[] = [];
let en = false;
let told = 0;
let paused = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let coach: CoachMsg | null = null;
let coachState = newCoach();
let stand: Stand = newStand();
/** zuletzt sprach die Seite (App offen) → beim Übernehmen nichts doppelt sagen */
let pageSpoke = true;
/** so viel hat sich die Uhr der Einheit seit dem Zeitplan der Seite durch Stehen verschoben (ms) */
const shift = () => (coach ? Math.max(0, stand.held - coach.stood) + still() : 0);
/** steht gerade ohne neue Messung (Auto-Pause): so lange schon (ms) */
const still = (now = Date.now()) => now - (stillAt(stand, now) ?? now);

function plan() {
  clearTimeout(timer);
  if (paused) return;
  const now = Date.now();
  const next = cues.find((c) => c.at + shift() > now);
  if (next) timer = setTimeout(workoutBackground, Math.max(1000, next.at + shift() - now + 30));
}

/** Zeitplan aus der Web-App (leer = keine Einheit bzw. Ansagen aus) */
export function setWorkout(m: WorkoutMsg) {
  cues = Array.isArray(m?.cues) ? m.cues.filter((c) => c && Number.isFinite(c.at) && typeof c.text === 'string').sort((a, b) => a.at - b.at) : [];
  en = !!m?.en;
  const c = m?.coach && m.coach.plan && Array.isArray(m.coach.plan.steps) && Number.isFinite(m.coach.base) ? m.coach : null;
  if (!c || c.id !== coach?.id) {
    coachState = newCoach();
    stand = newStand();
  }
  coach = c;
  // die Seite zählt das Stehen mit denselben Punkten – ihr Stand gilt
  if (c) stand = { ...stand, held: Number.isFinite(c.stood) ? c.stood : 0 };
  told = Date.now();
  plan();
}

/** Tour pausiert: die Uhr der Einheit steht – nichts ansagen (nach dem Fortsetzen schickt die Seite den Plan neu) */
export function workoutPaused(p: boolean) {
  // Pause von Hand rechnet die Seite an – hier beginnt das Stehen danach neu, sonst zählte sie doppelt
  if (paused && !p && stand.last != null) stand = { ...stand, last: Date.now(), run: 0 };
  paused = p;
  plan();
}

export function clearWorkout() {
  cues = [];
  coach = null;
  clearTimeout(timer);
}

/** Fällige Ansage sprechen – nur, wenn die App nicht offen ist (sonst spricht die Seite). */
export function workoutBackground() {
  const now = Date.now();
  if (cues.length && !paused && AppState.currentState !== 'active') {
    let hit: Cue | null = null;
    const d = shift();
    for (const c of cues) if (c.at + d > told && c.at + d <= now && now - c.at - d <= STALE) hit = c;
    if (hit) sayInBackground(hit.text, en);
  }
  told = now;
  plan();
}

/** Neuer Standort: Stehen mitzählen (immer), im Hintergrund die Ansagen zu Einheit + Strecke. Nach `guideStep` aufrufen (Stelle auf der Tour, Abbiegen zuerst). */
export function coachStep(l: Loc, background: boolean) {
  const c = coach;
  if (!c || paused) return;
  const speed = l.coords.speed;
  stand = standStep(stand, { time: l.timestamp, lat: l.coords.latitude, lng: l.coords.longitude, speed }, c.plan.bike);
  if (!background) {
    pageSpoke = true;
    return;
  }
  const wall = Date.now();
  // alte Punkte (gesammelt geliefert) sagen nichts über jetzt
  if (wall - l.timestamp > STALE) return;
  const elapsed = wall - c.base - stand.held;
  const along = c.routeId ? guideOn(c.routeId) : null;
  const now = { elapsed, along, kmh: speed != null && speed >= 0 ? speed * 3.6 : null, grade: gradeAt(c.profile, along), ele: eleOn(c.profile, along), hr: l.coords.hr, pw: l.coords.pw };
  coachState = coachSee(c.plan, coachState, now);
  if (pageSpoke) {
    pageSpoke = false;
    coachState = coachSkip(c.plan, coachState, now);
    return;
  }
  const spoke = lastSaidAt();
  if (spoke) coachState = coachSpoke(coachState, elapsed - (wall - spoke));
  const r = coachNext(c.plan, coachState, now);
  if (!r) return;
  coachState = r.state;
  sayInBackground(en ? r.say.en : r.say.de, en);
}
