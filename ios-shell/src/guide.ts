// Sprachansagen bei gesperrtem Bildschirm: dieselbe Rechnung wie die Web-App (app/src/lib/turns.ts, ohne Kartenwege =
// Knicke ≥ 55°), dazu „Tour verlassen“/„zurück“ und Ziel. Im Vordergrund sagt die Web-App an (über sayFromPage, gleiche Stimme) – hier nur im Hintergrund.
// Dieselbe Rechnung füllt die Live-Aktivität auf dem Sperrbildschirm (src/activity.ts, nur iPhone), auch ohne Ansagen.
import { setAudioModeAsync, setIsAudioActiveAsync } from 'expo-audio';
import * as Speech from 'expo-speech';
import { matchRoute, type LatLng } from '../../app/src/lib/geo';
import { findBends, nextGuide, sampleRoute, type Bend, type Guide, type Samples } from '../../app/src/lib/turns';
import { arriveStep, gateFor, lastPass, newGate, passAlong, type ArriveGate } from '../../app/src/lib/arriveGate';
import { sayMore } from '../../app/src/lib/spoken';
import { isFoot, type Sport } from '../../app/src/lib/sport';
import { isShortLap } from '../../app/src/lib/lapRules';
import { activityGuide, activityOff, activityStop, activityTour } from './activity';
import { lapFix, lapGoalOn, lapping } from './laps';
import type { Loc } from './location';

export type NavMsg = {
  on: boolean;
  voice?: boolean;
  /** gewählte Stimme (expo-speech identifier, = voiceURI in Safari) */
  voiceId?: string;
  lang?: 'de' | 'en';
  sport?: string;
  /** Name der Sportart in der App-Sprache (Live-Aktivität) */
  sportLabel?: string;
  /** Start der Aufzeichnung (ms) */
  startedAt?: number;
  /** pausiert seit (ms) */
  pausedAt?: number | null;
  /** in der App gewählte Farbe (Live-Aktivität / Android-Mitteilung) */
  color?: string;
  route?: { id: string; points: [number, number][]; cumulative: number[]; length: number } | null;
};

type Nav = { id: string; points: LatLng[]; cumulative: number[]; length: number; samples: Samples; bends: Bend[]; voice: boolean; en: boolean; fast: boolean; radius: number; /** Anfahrt zum Start: Ziel zählt noch nicht */ approach: boolean; gate: ArriveGate; /** kurze Runde: Rundenzeit statt „Ziel erreicht“ */ short: boolean };

let voiceId: string | undefined;

const FAST = ['rad', 'mtb', 'rennrad', 'ski', 'telemark'];
let nav: Nav | null = null;
const said = new Set<string>();
let off = false;
let lastAlong: number | undefined;

/** Strecke auf der Tour (m) für die Gruppentour im Hintergrund (src/groupLive.ts) – nur, wenn gerade diese Tour geführt wird */
export const guideAlong = (routeId: string) => (nav?.id === routeId ? lastAlong ?? null : null);
/** Stelle auf der Tour für die Ansagen der Einheit (src/workout.ts): nur auf der Tour, sonst null */
export const guideOn = (routeId: string) => (nav?.id === routeId && !off ? lastAlong ?? null : null);
let saidAt = 0;
/** wann die Hülle zuletzt etwas angesagt hat (ms) – der Coach hält Abstand zum Abbiegen */
export const lastSaidAt = () => saidAt;

export function setNav(m: NavMsg) {
  voiceId = m.voiceId;
  if (!m.on) {
    nav = null;
    activityStop();
    return;
  }
  const en = m.lang === 'en';
  const withRoute = !!m.route && m.route.points.length > 1;
  activityTour({ sport: m.sport ?? 'wandern', label: m.sportLabel ?? 'Tour', startedAt: m.startedAt ?? Date.now(), pausedAt: m.pausedAt ?? null, en, color: m.color ?? '#438482' }, withRoute);
  if (!m.route || !withRoute) {
    nav = null;
    return;
  }
  if (nav?.id === m.route.id) {
    nav.voice = m.voice !== false;
    nav.en = m.lang === 'en';
    nav.fast = FAST.includes(m.sport ?? '');
    return;
  }
  const points = m.route.points.map(([lat, lng]) => ({ lat, lng }));
  const samples = sampleRoute(points, m.route.cumulative);
  nav = {
    id: m.route.id, points, cumulative: m.route.cumulative, length: m.route.length, samples, bends: findBends(samples), voice: m.voice !== false, en: m.lang === 'en', fast: FAST.includes(m.sport ?? ''),
    // Ankunft wie in der App (lib/arriveGate): Radius 40 m zu Fuß, sonst 80 m
    radius: isFoot((m.sport ?? 'wandern') as Sport) ? 40 : 80,
    gate: newGate(m.route.id, m.startedAt ?? Date.now(), m.route.length),
    approach: false,
    short: isShortLap({ points, length: m.route.length }, m.sport as Sport | undefined),
  };
  said.clear();
  off = false;
  lastAlong = undefined;
  activityGuide(nextGuide(samples, nav.bends, [], 0, nav.length), '', 0, nav.length, 0, nav.en, false);
  audio();
}

let audioSet = false;
/** Ansagen auch im Lautlos-Modus und im Hintergrund, Musik wird leiser */
function audio() {
  if (audioSet) return;
  audioSet = true;
  void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'duckOthers', allowsRecording: false, shouldRouteThroughEarpiece: false }).catch(() => {
    audioSet = false;
  });
}

// Musik (Spotify …) nur während der Ansage leiser: danach Audio-Sitzung freigeben, sonst bleibt sie die ganze Tour gedimmt.
let talking = 0;
let release: ReturnType<typeof setTimeout> | undefined;
function utter(text: string, language: string, voice: string | undefined) {
  clearTimeout(release);
  talking++;
  void setIsAudioActiveAsync(true).catch(() => undefined);
  const done = () => {
    talking = Math.max(0, talking - 1);
    if (talking) return;
    release = setTimeout(() => void setIsAudioActiveAsync(false).catch(() => undefined), 400);
  };
  Speech.speak(text, { language, voice, rate: 1, onDone: done, onStopped: done, onError: done });
}

function say(text: string, en: boolean) {
  saidAt = Date.now();
  utter(text, en ? 'en-GB' : 'de-DE', voiceId);
}

/** Ansage im Hintergrund außerhalb der Abbiegehinweise (Kilometer-Ansage, src/km.ts) */
export function sayInBackground(text: string, en: boolean) {
  audio();
  say(text, en);
}

/** Ansage der Web-App im Vordergrund (src/lib/voice.ts: {type:'say'}). */
export function sayFromPage(text: string, language: string, voice: string | undefined, urgent: boolean) {
  audio();
  if (urgent) {
    void Speech.stop();
    talking = 0;
  }
  utter(text, language, voice);
}

export function hush() {
  void Speech.stop();
  talking = 0;
  release = setTimeout(() => void setIsAudioActiveAsync(false).catch(() => undefined), 400);
}

/** Stimmen des Geräts für die Auswahl (Profil → Design) */
export async function deviceVoices() {
  const all = await Speech.getAvailableVoicesAsync().catch(() => []);
  return all.map((v) => ({ id: v.identifier, name: v.name, lang: v.language, quality: String(v.quality) }));
}

const meters = (m: number, en: boolean) => {
  const r = m >= 1000 ? Math.round(m / 100) / 10 : m >= 200 ? Math.round(m / 50) * 50 : Math.round(m / 10) * 10;
  if (r >= 1000) return en ? `${r / 1000} kilometres` : `${String(r / 1000).replace('.', ',')} Kilometern`;
  return en ? `${r} metres` : `${r} Metern`;
};

function phrase(g: Guide, en: boolean): string {
  // ohne „2. Abzweigung“ (wie die Seite seit 8e32e27)
  const right = g.side === 'right';
  if (en) {
    const side = right ? 'right' : 'left';
    switch (g.kind) {
      case 'slight': return `keep slightly ${side}`;
      case 'sharp': return `turn sharp ${side}`;
      case 'uturn': return 'turn around';
      case 'curve': return `sharp ${side} bend`;
      default: return `turn ${side}`;
    }
  }
  const side = right ? 'rechts' : 'links';
  switch (g.kind) {
    case 'slight': return `leicht ${side} halten`;
    case 'sharp': return `scharf ${side} abbiegen`;
    case 'uturn': return 'wenden';
    case 'curve': return right ? 'scharfe Rechtskurve' : 'scharfe Linkskurve';
    default: return `${side} abbiegen`;
  }
}

/** Stand der Ankunft aus der Seite (überlebt dort auch einen Neustart); älter als der hier weitergezählte = behalten */
export function setGate(g: ArriveGate | null | undefined, approach: boolean) {
  if (!nav) return;
  if (g && g.routeId === nav.id && (g.last?.time ?? 0) >= (nav.gate.last?.time ?? 0)) nav.gate = gateFor(g, nav, g.startedAt);
  nav.approach = approach;
}

/** Neuer Standort. `background` = Bildschirm aus bzw. App nicht offen → selbst ansagen. */
export function guideStep(l: Loc, background: boolean) {
  const n = nav;
  if (!n) return;
  const speak = background && n.voice;
  const pos = { lat: l.coords.latitude, lng: l.coords.longitude };
  // ohne bisherige Stelle ab dem Start suchen (wie lib/navigation step): bei Runden liegt das Ende am Start – sonst stand die
  // Live-Aktivität nach 1 s auf „Ziel erreicht“, 0 m (Nutzer 16.12.)
  const m = matchRoute(pos, n.points, n.cumulative, lastAlong ?? 0);
  if (!m) return;
  lastAlong = m.along;
  if (n.approach && m.distance <= 50 && m.along <= 500) n.approach = false;
  const was = n.gate;
  if (!n.approach) n.gate = arriveStep(was, { ...pos, time: l.timestamp, accuracy: l.coords.accuracy }, n, m.along, m.distance, n.radius);
  const en = n.en;
  if (n.gate.arrived && !was.arrived) m.along = lastAlong = n.length;
  else if (n.gate.passes > was.passes) {
    // Acht: durchs Ziel, aber noch nicht fertig (wie lib/tracking)
    m.along = lastAlong = passAlong(n.gate, n, n.radius, m.along);
    const more = sayMore(n.length - m.along);
    if (speak && !n.short && !lapping() && !lapGoalOn()) say(en ? more.en : more.de, en);
  }
  // Runden: Zeit ansagen, danach die Tour von vorn führen (sonst hinge die Stelle am Ziel fest)
  const lap = lapFix(l, n, m.along, m.distance, lastPass(n.gate, n, n.radius));
  if (lap?.say && background) say(lap.say, lap.en);
  if (lap?.restart != null) {
    if (m.along > n.length / 2) m.along = lastAlong = lap.restart;
    n.gate = newGate(n.id, n.gate.startedAt, n.length);
    if (!n.short) said.clear();
  }
  const noFinish = n.short || lapping() || lapGoalOn();
  const once = (key: string, text: string) => {
    if (said.has(key)) return;
    said.add(key);
    if (speak) say(text, en);
  };

  // Tour verlassen / zurück (mit Abstand dazwischen, damit es nicht hin und her springt)
  if (!off && m.distance > 60 && (l.coords.accuracy ?? 0) < 50) {
    off = true;
    activityOff(m.distance, m.along, n.length, en);
    if (speak) say(en ? `You have left the tour. ${meters(m.distance, en)} away.` : `Du hast die Tour verlassen. ${meters(m.distance, en)} daneben.`.replace('Metern daneben', 'Meter daneben').replace('Kilometern daneben', 'Kilometer daneben'), en);
    return;
  }
  if (off && m.distance < 30) {
    off = false;
    if (speak) say(en ? 'Back on the tour.' : 'Zurück auf der Tour.', en);
  }
  if (off) return activityOff(m.distance, m.along, n.length, en);

  const g = nextGuide(n.samples, n.bends, [], m.along, n.length);
  const far = n.fast ? 300 : 120, near = n.fast ? 60 : 25;
  activityGuide(g, phrase(g, en), m.along, n.length, near, en, n.gate.arrived && !noFinish);
  const key = `${n.id}:${Math.round(g.along)}`;
  if (g.kind === 'finish') {
    if (noFinish) return;
    if (n.gate.arrived) once(`${key}:ziel`, en ? 'You have reached your destination.' : 'Du hast dein Ziel erreicht.');
    else if (g.dist <= far && g.dist > near * 2) once(`${key}:far`, en ? `In ${meters(g.dist, en)} you reach your destination.` : `In ${meters(g.dist, en)} erreichst du dein Ziel.`);
  } else if (g.kind !== 'straight') {
    const p = phrase(g, en);
    if (g.dist <= near) once(`${key}:near`, en ? `Now ${p}.` : `Jetzt ${p}.`);
    else if (g.dist <= far && g.dist > near * 2) once(`${key}:far`, `In ${meters(g.dist, en)} ${p}.`);
  }
}
