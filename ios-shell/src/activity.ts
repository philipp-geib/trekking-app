// iPhone: Live-Aktivität auf dem Sperrbildschirm (und in der Dynamic Island), solange eine Tour läuft – wie Komoot: Sportart,
// laufende Zeit, Strecke · Aufstieg · Abstieg; mit Tourlinie nächste Abbiegung mit Pfeil, Fortschritt, Reststrecke. Antippen öffnet die Navigation.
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

const IOS = Platform.OS === 'ios';
const ANDROID = Platform.OS === 'android';
// Nur Hintergrund + Link wirken noch; Schrift, Abstände, Bildgröße legt live-activity/LiveActivityView.swift fest
const CONFIG: LiveActivity.LiveActivityConfig = {
  backgroundColor: '#438482',
  deepLinkUrl: 'open?to=/navigation',
};

let id: string | null = null;
let last = '';

/** Kurz und gerundet – ändert sich seltener → weniger Aktualisierungen (Akku) */
export function shortDistance(m: number, en: boolean) {
  if (m >= 1000) {
    const km = (Math.round(m / 100) / 10).toFixed(1);
    return `${en ? km : km.replace('.', ',')} km`;
  }
  return `${m >= 200 ? Math.round(m / 50) * 50 : Math.round(m / 10) * 10} m`;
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
type Stats = { distance: number; up: number; down: number };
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
    ? { dist: 'Distance', up: 'Ascent', down: 'Descent', time: 'Time', left: 'To go', paused: 'Paused' }
    : { dist: 'Strecke', up: 'Aufstieg', down: 'Abstieg', time: 'Zeit', left: 'Noch', paused: 'Pausiert' };

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Android: Inhalt der Mitteilung (rein, für Tests) – Bilder aus modules/live-note (scripts/note-icons.py) */
export function noteContent(f: Frame, st: Stats, h: Hint | null, frame = 0): LiveNote {
  const en = f.en, L = labels(en);
  const dist = trackDistance(st.distance, en);
  const base = { task: TASK, startedAt: f.startedAt, pausedAt: f.pausedAt, color: f.color };
  const stopped = f.pausedAt ? `${clock(f.pausedAt - f.startedAt)} · ` : '';
  if (h)
    return { ...base, title: h.title, text: `${stopped}${dist} · ${en ? `${shortDistance(h.left, en)} to go` : `noch ${shortDistance(h.left, en)}`}`, sub: f.pausedAt ? `${f.label} · ${L.paused}` : f.label, image: `arr_${h.image.replace(/-/g, '_')}`, progress: h.progress, chip: h.chip };
  return {
    ...base,
    title: f.pausedAt ? `${f.label} · ${L.paused}` : f.label,
    text: `${stopped}${dist} · ↑ ${meters(st.up, en)} · ↓ ${meters(st.down, en)}`,
    image: figureName(f.sport, f.pausedAt ? 0 : frame).replace(/-/g, '_'),
    progress: null,
    chip: dist,
  };
}

/** Inhalt der Aktivität (rein, für Tests) */
export function activityState(f: Frame, st: Stats, h: Hint | null, frame = 0): LiveActivity.LiveActivityState {
  const en = f.en, L = labels(en);
  const v = h
    ? [[trackDistance(st.distance, en), L.dist], [shortDistance(h.left, en), L.left]]
    : [[trackDistance(st.distance, en), L.dist], [meters(st.up, en), L.up], [meters(st.down, en), L.down]];
  const subtitle = JSON.stringify({ s: f.sport, l: f.label, t: f.startedAt, z: f.pausedAt, v, ...(h ? { tl: L.time } : {}), pz: L.paused, fg: figureName(f.sport, f.pausedAt ? 0 : frame), ic: `ico-${motionOf(f.sport)}`, c: f.color });
  if (!h) return { title: f.label, subtitle };
  return { title: h.title, subtitle, progressBar: { progress: h.progress }, imageName: h.image, dynamicIslandImageName: h.image };
}

function render() {
  if (!frame || !(IOS || ANDROID)) return;
  // Figur nicht im Vergleich: sie wechselt nur mit, wenn sich sonst etwas ändert (keine zusätzlichen Aktualisierungen)
  const key = JSON.stringify(ANDROID ? noteContent(frame, stats, hint) : activityState(frame, stats, hint));
  if (key === last) return;
  last = key;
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

/** Strecke, Auf-/Abstieg (Web-App bzw. im Hintergrund weitergezählt, src/km.ts) */
export function activityStats(st: Stats) {
  stats = { distance: st.distance, up: st.up, down: st.down };
  render();
}

const progressOf = (along: number, length: number) => (length > 0 ? Math.round((along / length) * 100) / 100 : 0);

/** Unterwegs auf der Tour: `text` = Hinweis wie in der Ansage („rechts abbiegen“) */
export function activityGuide(g: Guide, text: string, along: number, length: number, near: number, en: boolean) {
  const now = g.dist <= near;
  let title: string;
  if (g.kind === 'finish') title = now ? (en ? 'Destination reached' : 'Ziel erreicht') : en ? `Destination in ${shortDistance(g.dist, en)}` : `Ziel in ${shortDistance(g.dist, en)}`;
  else if (g.kind === 'straight') title = en ? 'Follow the tour' : 'Der Tour folgen';
  else title = now ? `${en ? 'Now' : 'Jetzt'} ${text}` : `In ${shortDistance(g.dist, en)} ${text}`;
  const chip = g.kind === 'finish' || g.kind === 'straight' ? shortDistance(Math.max(0, length - along), en) : shortDistance(g.dist, en);
  hint = { title, image: imageFor(g), progress: progressOf(along, length), left: Math.max(0, length - along), chip };
  render();
}

/** Neben der Tour */
export function activityOff(distance: number, along: number, length: number, en: boolean) {
  hint = {
    title: en ? `Off the tour · ${shortDistance(distance, en)} away` : `Tour verlassen · ${shortDistance(distance, en)} daneben`,
    image: 'off',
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
