// iPhone: Live-Aktivität auf dem Sperrbildschirm (und in der Dynamic Island), solange eine Tour läuft – wie Komoot: Sportart,
// Bewegungszeit, Tempo · Ø Tempo · Strecke (Auto-Pause wie Strava); mit Tourlinie nächste Abbiegung mit Pfeil, Fortschritt, Reststrecke. Antippen öffnet die Navigation.
// Aussehen: live-activity/*.swift (ersetzt die Ansicht von expo-live-activity, plugins/withLiveActivityView.js).
// Entsperren ersetzt sie nicht (Apple lässt keine App über den Sperrbildschirm), aber man sieht das Wichtigste sofort.
// Android: dasselbe als Mitteilung der Aufzeichnung (modules/live-note, ab Android 16 „Live-Update“), Inhalt aus noteContent().
import { Platform } from 'react-native';
import * as LiveActivity from 'expo-live-activity';
import { endLiveActivities } from '../modules/live-end';
import { showLiveNote, type LiveNote } from '../modules/live-note';
import { TASK } from './task';
import { MOTION } from '../../app/src/lib/sportPose';
import type { Sport } from '../../app/src/lib/sport';
import type { Guide } from '../../app/src/lib/turns';
import { autoPaused, lastMove, pauseGap } from '../../app/src/lib/moving';

const IOS = Platform.OS === 'ios';
const ANDROID = Platform.OS === 'android';
// Nur Hintergrund + Link wirken noch; Schrift, Abstände, Bildgröße legt live-activity/LiveActivityView.swift fest
const CONFIG: LiveActivity.LiveActivityConfig = {
  backgroundColor: '#438482',
  deepLinkUrl: 'open?to=/navigation',
};

let id: string | null = null;
let last = '';

/** Kurz und gerundet – ändert sich seltener → weniger Aktualisierungen (Akku). Geschütztes Leerzeichen: „130 m“ bricht nie um (Nutzer 25.12.) */
export function shortDistance(m: number, en: boolean) {
  if (m >= 1000) {
    const km = (Math.round(m / 100) / 10).toFixed(1);
    return `${en ? km : km.replace('.', ',')}\u00a0km`;
  }
  return `${m >= 200 ? Math.round(m / 50) * 50 : Math.round(m / 10) * 10}\u00a0m`;
}

export function imageFor(g: Pick<Guide, 'kind' | 'side'>) {
  const side = g.side ?? 'right';
  switch (g.kind) {
    case 'finish': return 'finish';
    case 'straight': return 'straight';
    case 'uturn': return 'uturn';
    case 'slight': return `slight-${side}`;
    case 'sharp':
    case 'curve': return `sharp-${side}`;
    default: return side;
  }
}

// Rahmen der Aktivität: Sportart, Start/Pause, Werte (Strecke, Auf-/Abstieg) – die eigene Ansicht (live-activity/*.swift) liest sie
// als JSON aus dem Untertitel. Mit Tour kommt der Hinweis (Titel + Pfeil + Fortschritt) dazu.
/** color = in der App gewählte Farbe (Design) */
type Frame = { sport: string; label: string; startedAt: number; pausedAt: number | null; en: boolean; color: string };
/** moving = Bewegungszeit bis zum letzten Punkt (ms), last = Zeit des letzten Punkts, speed = aktuelles Tempo (m/s) – fehlen bei Web-Ständen vor dem 16.12. */
type Stats = { distance: number; up: number; down: number; moving?: number; last?: number; speed?: number | null; /** zuletzt klar in Bewegung, auch ohne Punkt (schwaches GPS, lib/moving `lastMove`) */ moveAt?: number };
/** chip = ganz kurz für die Statusleiste (Android 16) */
type Hint = { title: string; image: string; progress: number; left: number; chip: string };

let frame: Frame | null = null;
let stats: Stats = { distance: 0, up: 0, down: 0 };
let hint: Hint | null = null;
/** Bild der Figur (wie die Animation in der Navigation, assets/liveActivity/fig-*.png aus scripts/live-figures.mjs): iOS erlaubt dort
 *  keine Animation – bei jeder ohnehin fälligen Aktualisierung kommt die nächste Phase (iOS blendet über), pausiert = Ruhepose */
export const FIG_FRAMES = 8;
let figFrame = 0;
const motionOf = (sport: string) => MOTION[sport as Sport] ?? 'walk';
export const figureName = (sport: string, frame: number) => `fig-${motionOf(sport)}-${frame % FIG_FRAMES}`;

const meters = (m: number, en: boolean) => `${Math.round(m).toLocaleString(en ? 'en-GB' : 'de-DE')} m`;

/** Strecke wie in der App: unter 1 km in Metern, dann eine Nachkommastelle */
export function trackDistance(m: number, en: boolean) {
  if (m < 1000) return `${Math.round(m)} m`;
  const km = (Math.floor(m / 100) / 10).toFixed(1);
  return `${en ? km : km.replace('.', ',')} km`;
}

const labels = (en: boolean) =>
  en
    ? { dist: 'Distance', up: 'Ascent', down: 'Descent', time: 'Time', left: 'To go', paused: 'Paused', speed: 'Speed', avg: 'Avg speed' }
    : { dist: 'Strecke', up: 'Aufstieg', down: 'Abstieg', time: 'Zeit', left: 'Noch', paused: 'Pausiert', speed: 'Tempo', avg: 'Ø Tempo' };

/** km/h mit einer Nachkommastelle */
export const kmh = (ms: number | null | undefined, en: boolean) => {
  if (ms == null || !isFinite(ms)) return '–';
  const v = (Math.round(ms * 36) / 10).toFixed(1);
  return `${en ? v : v.replace('.', ',')} km/h`;
};

/**
 * Zeit wie in der App = Bewegungszeit (Nutzer 16.12., wie Strava): Start so gelegt, dass iOS ab dem letzten Punkt weiterzählt; seit `pauseGap`
 * kein Punkt (man steht) = Auto-Pause, Zeit steht. Ohne Bewegungszeit (alte Web-App) wie früher die Zeit seit dem Start.
 */
export function timing(f: Frame, st: Stats, now: number): Frame & { auto: boolean; /** Uhr bleibt hier von selbst stehen */ until?: number } {
  // noch kein Punkt: 0:00:00 wie in der App, nicht die Zeit seit dem Antippen (Nutzer 26.12.: oben 0:02:45, in der App 0:00:35)
  if (st.moving == null && !st.distance) return { ...f, pausedAt: f.startedAt, auto: !f.pausedAt };
  if (st.moving == null || st.last == null) return { ...f, auto: false };
  const move = lastMove(st.last, st.moveAt)!;
  const auto = !f.pausedAt && autoPaused(move, now, f.sport);
  return { ...f, startedAt: st.last - st.moving, pausedAt: f.pausedAt ? st.last : auto ? move : null, auto, until: move + pauseGap(f.sport) };
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Android: Inhalt der Mitteilung (rein, für Tests) – Bilder aus modules/live-note (scripts/note-icons.py) */
export function noteContent(f0: Frame, st: Stats, h: Hint | null, frame = 0, now = Date.now()): LiveNote {
  const f = timing(f0, st, now);
  const en = f.en, L = labels(en);
  // Auto-Pause ohne Wort (Nutzer 25.12.): Zeit und Figur stehen, das reicht – nur die Pause von Hand steht da
  const label = f.pausedAt && !f.auto ? `${f.label} · ${L.paused}` : f.label;
  const dist = trackDistance(st.distance, en);
  const base = { task: TASK, startedAt: f.startedAt, pausedAt: f.pausedAt, color: f.color };
  const stopped = f.pausedAt ? `${clock(f.pausedAt - f.startedAt)} · ` : '';
  if (h)
    return { ...base, title: h.title, text: `${stopped}${dist} · ${en ? `${shortDistance(h.left, en)} to go` : `noch ${shortDistance(h.left, en)}`}`, sub: label, image: `arr_${h.image.replace(/-/g, '_')}`, progress: h.progress, chip: h.chip };
  return {
    ...base,
    title: label,
    text: st.moving == null ? `${stopped}${dist} · ↑ ${meters(st.up, en)} · ↓ ${meters(st.down, en)}` : `${stopped}${values(f, st).map((v) => v[0]).join(' · ')}`,
    image: figureName(f.sport, f.pausedAt ? 0 : frame).replace(/-/g, '_'),
    progress: null,
    chip: dist,
  };
}

/** Inhalt der Aktivität (rein, für Tests) */
/** Werte ohne Tour (Nutzer 16.12.): aktuelles Tempo · Ø Tempo · Strecke; steht man, Tempo 0 */
function values(f: Frame & { auto: boolean }, st: Stats): string[][] {
  const en = f.en, L = labels(en);
  if (st.moving == null) return [[trackDistance(st.distance, en), L.dist], [meters(st.up, en), L.up], [meters(st.down, en), L.down]];
  const avg = st.moving > 0 ? st.distance / (st.moving / 1000) : null;
  return [[kmh(f.pausedAt ? 0 : st.speed, en), L.speed], [kmh(avg, en), L.avg], [trackDistance(st.distance, en), L.dist]];
}

export function activityState(f0: Frame, st: Stats, h: Hint | null, frame = 0, now = Date.now()): LiveActivity.LiveActivityState {
  const f = timing(f0, st, now);
  const en = f.en, L = labels(en);
  const v = h ? [[trackDistance(st.distance, en), L.dist], [shortDistance(h.left, en), L.left]] : values(f, st);
  const subtitle = JSON.stringify({ s: f.sport, l: f.label, t: f.startedAt, z: f.pausedAt, e: f.until, v, ...(h ? { tl: L.time } : {}), pz: f.auto ? '' : L.paused, fg: figureName(f.sport, f.pausedAt ? 0 : frame), ic: `ico-${motionOf(f.sport)}`, c: f.color });
  if (!h) return { title: f.label, subtitle };
  return { title: h.title, subtitle, progressBar: { progress: h.progress }, imageName: h.image, dynamicIslandImageName: h.image };
}

/** Höchstens alle 3 s aktualisieren (Tempo ändert sich mit jedem Punkt; Akku, iOS drosselt sonst selbst) */
const MIN_GAP = 3000;
let lastAt = 0;
let later: ReturnType<typeof setTimeout> | undefined;
/** weckt nach `pauseGap` ohne neuen Punkt, damit die Zeit steht (Auto-Pause) */
let pauseCheck: ReturnType<typeof setTimeout> | undefined;

function render() {
  if (!frame || !(IOS || ANDROID)) return;
  const wait = lastAt + MIN_GAP - Date.now();
  if (wait > 0) {
    later ??= setTimeout(() => { later = undefined; render(); }, wait);
    return;
  }
  // Figur nicht im Vergleich: sie wechselt nur mit, wenn sich sonst etwas ändert (keine zusätzlichen Aktualisierungen)
  const key = JSON.stringify(ANDROID ? noteContent(frame, stats, hint) : activityState(frame, stats, hint));
  if (key === last) return;
  last = key;
  lastAt = Date.now();
  figFrame = (figFrame + 1) % FIG_FRAMES;
  if (ANDROID) {
    // Dienst-Mitteilung noch nicht da (Start dauert) bzw. Mitteilungen aus → beim nächsten Mal wieder versuchen
    if (!showLiveNote(noteContent(frame, stats, hint, figFrame))) last = '';
    return;
  }
  const state = activityState(frame, stats, hint, figFrame);
  try {
    if (id) LiveActivity.updateActivity(id, state);
    else {
      id = LiveActivity.startActivity(state, CONFIG) || null;
      // Neue Aktivität: alte aus einem früheren App-Prozess weg (Kennung ging verloren → hätte nach dem Speichern weiter „läuft“ gezeigt)
      if (id) endLiveActivities(id);
    }
  } catch {
    // Live-Aktivitäten aus (Einstellungen) oder iOS < 16.2
  }
}

/** Tour läuft (bei jedem nav-Telegramm): Sportart, Start, Pause; ohne Tourlinie kein Hinweis */
export function activityTour(f: Frame, withRoute: boolean) {
  frame = f;
  if (!withRoute) hint = null;
  render();
}

/** Fährt klar, aber GPS zu ungenau für einen Punkt: Zeit läuft weiter, Tempo stimmt (wie `tour.moveAt` in der App) */
export function activityMoving(time: number, speed: number) {
  if (stats.last != null) activityStats({ ...stats, moveAt: time, speed });
}

/** Strecke, Auf-/Abstieg (Web-App bzw. im Hintergrund weitergezählt, src/km.ts) */
export function activityStats(st: Stats) {
  stats = { distance: st.distance, up: st.up, down: st.down, moving: st.moving, last: st.last, speed: st.speed, moveAt: st.moveAt };
  if (pauseCheck) clearTimeout(pauseCheck);
  if (st.last != null) pauseCheck = setTimeout(render, Math.max(0, lastMove(st.last, st.moveAt)! + pauseGap(frame?.sport) - Date.now()) + 500);
  render();
}

/** vor dem Neulegen des Wegs schon gegangen (m): Balken läuft nach dem Umkehren weiter wie „x von y“ in der App; „Noch“ bleibt der Rest der Linie */
let plus = 0;
export const activityPlus = (m: number) => void (plus = m);
const progressOf = (along: number, length: number) => (length > 0 ? Math.round(((plus + along) / (plus + length)) * 100) / 100 : 0);

/** Unterwegs auf der Tour: `text` = Hinweis wie in der Ansage („rechts abbiegen“) */
/** `arrived`: Ankunft steht fest (lib/arriveGate) – nur dann „Ziel erreicht“, nie allein nach dem Rest */
export function activityGuide(g: Guide, text: string, along: number, length: number, near: number, en: boolean, arrived: boolean) {
  const now = g.dist <= near;
  let title: string;
  if (g.kind === 'finish') title = arrived ? (en ? 'Destination reached' : 'Ziel erreicht') : en ? `Destination in ${shortDistance(Math.max(g.dist, 10), en)}` : `Ziel in ${shortDistance(Math.max(g.dist, 10), en)}`;
  else if (g.kind === 'straight') title = en ? 'Follow the tour' : 'Der Tour folgen';
  else title = now ? `${en ? 'Now' : 'Jetzt'} ${text}` : `In ${shortDistance(g.dist, en)} ${text}`;
  const chip = g.kind === 'finish' || g.kind === 'straight' ? shortDistance(Math.max(0, length - along), en) : shortDistance(g.dist, en);
  hint = { title, image: imageFor(g), progress: progressOf(along, length), left: Math.max(0, length - along), chip };
  render();
}

/** Tour geschafft, weiter unterwegs: Werte wie ohne Tour */
export function activityFree() {
  if (!hint) return;
  hint = null;
  render();
}

/** Neben der Tour; `toStart` = weit weg gestartet, erst zum Start (wie der Chip in der App) */
export function activityOff(distance: number, along: number, length: number, en: boolean, toStart = false) {
  hint = {
    title: `${shortDistance(distance, en)} ${toStart ? (en ? 'to the start' : 'zum Start') : en ? 'off the tour' : 'neben der Tour'}`,
    image: toStart ? 'finish' : 'off',
    progress: progressOf(along, length),
    left: Math.max(0, length - along),
    chip: shortDistance(distance, en),
  };
  render();
}

export function activityStop() {
  frame = null;
  hint = null;
  stats = { distance: 0, up: 0, down: 0 };
  if (pauseCheck) clearTimeout(pauseCheck);
  if (later) clearTimeout(later);
  later = undefined;
  lastAt = 0;
  if (ANDROID) last = ''; // Mitteilung verschwindet mit dem Dienst
  if (!IOS) return;
  const was = id;
  id = null;
  last = '';
  // Alle beenden, nicht nur die bekannte: nach einem Neustart der App im Hintergrund kennt die Hülle die Kennung nicht mehr (Nutzer 14.12.)
  endLiveActivities();
  if (!was) return;
  try {
    LiveActivity.stopActivity(was, { title: 'TREKKING' });
  } catch {
    // schon weg
  }
}
