// iPhone: Live-Aktivität auf dem Sperrbildschirm (und in der Dynamic Island), solange eine Tour läuft – wie Komoot: Sportart,
// laufende Zeit, Strecke · Aufstieg · Abstieg; mit Tourlinie nächste Abbiegung mit Pfeil, Fortschritt, Reststrecke. Antippen öffnet die Navigation.
// Aussehen: live-activity/*.swift (ersetzt die Ansicht von expo-live-activity, plugins/withLiveActivityView.js).
// Entsperren ersetzt sie nicht (Apple lässt keine App über den Sperrbildschirm), aber man sieht das Wichtigste sofort.
import { Platform } from 'react-native';
import * as LiveActivity from 'expo-live-activity';
import { MOTION } from '../../app/src/lib/sportPose';
import type { Sport } from '../../app/src/lib/sport';
import type { Guide } from '../../app/src/lib/turns';

const IOS = Platform.OS === 'ios';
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
type Frame = { sport: string; label: string; startedAt: number; pausedAt: number | null; en: boolean };
type Stats = { distance: number; up: number; down: number };
type Hint = { title: string; image: string; progress: number; left: number };

let frame: Frame | null = null;
let stats: Stats = { distance: 0, up: 0, down: 0 };
let hint: Hint | null = null;
/** Bild der Figur (wie die Animation in der Navigation, assets/liveActivity/fig-*.png aus scripts/live-figures.mjs): iOS erlaubt dort
 *  keine Animation – bei jeder ohnehin fälligen Aktualisierung kommt die nächste Phase (iOS blendet über), pausiert = Ruhepose */
export const FIG_FRAMES = 8;
let figFrame = 0;
export const figureName = (sport: string, frame: number) => `fig-${MOTION[sport as Sport] ?? 'walk'}-${frame % FIG_FRAMES}`;

const meters = (m: number, en: boolean) => `${Math.round(m).toLocaleString(en ? 'en-GB' : 'de-DE')} m`;

/** Strecke wie in der App: unter 1 km in Metern, dann eine Nachkommastelle */
export function trackDistance(m: number, en: boolean) {
  if (m < 1000) return `${Math.round(m)} m`;
  const km = (Math.floor(m / 100) / 10).toFixed(1);
  return `${en ? km : km.replace('.', ',')} km`;
}

/** Inhalt der Aktivität (rein, für Tests) */
export function activityState(f: Frame, st: Stats, h: Hint | null, frame = 0): LiveActivity.LiveActivityState {
  const en = f.en;
  const L = en
    ? { dist: 'Distance', up: 'Ascent', down: 'Descent', time: 'Time', left: 'To go', paused: 'Paused' }
    : { dist: 'Strecke', up: 'Aufstieg', down: 'Abstieg', time: 'Zeit', left: 'Noch', paused: 'Pausiert' };
  const v = h
    ? [[trackDistance(st.distance, en), L.dist], [shortDistance(h.left, en), L.left]]
    : [[trackDistance(st.distance, en), L.dist], [meters(st.up, en), L.up], [meters(st.down, en), L.down]];
  const subtitle = JSON.stringify({ s: f.sport, l: f.label, t: f.startedAt, z: f.pausedAt, v, ...(h ? { tl: L.time } : {}), pz: L.paused, fg: figureName(f.sport, f.pausedAt ? 0 : frame) });
  if (!h) return { title: f.label, subtitle };
  return { title: h.title, subtitle, progressBar: { progress: h.progress }, imageName: h.image, dynamicIslandImageName: h.image };
}

function render() {
  if (!IOS || !frame) return;
  // Figur nicht im Vergleich: sie wechselt nur mit, wenn sich sonst etwas ändert (keine zusätzlichen Aktualisierungen)
  const key = JSON.stringify(activityState(frame, stats, hint));
  if (key === last) return;
  last = key;
  figFrame = (figFrame + 1) % FIG_FRAMES;
  const state = activityState(frame, stats, hint, figFrame);
  try {
    if (id) LiveActivity.updateActivity(id, state);
    else id = LiveActivity.startActivity(state, CONFIG) || null;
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
  hint = { title, image: imageFor(g), progress: progressOf(along, length), left: Math.max(0, length - along) };
  render();
}

/** Neben der Tour */
export function activityOff(distance: number, along: number, length: number, en: boolean) {
  hint = {
    title: en ? `Off the tour · ${shortDistance(distance, en)} away` : `Tour verlassen · ${shortDistance(distance, en)} daneben`,
    image: 'off',
    progress: progressOf(along, length),
    left: Math.max(0, length - along),
  };
  render();
}

export function activityStop() {
  frame = null;
  hint = null;
  stats = { distance: 0, up: 0, down: 0 };
  if (!IOS || !id) return;
  const was = id;
  id = null;
  last = '';
  try {
    LiveActivity.stopActivity(was, { title: 'TREKKING' });
  } catch {
    // schon weg
  }
}
