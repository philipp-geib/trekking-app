// Sprachansagen bei gesperrtem Bildschirm: dieselbe Rechnung wie die Web-App (app/src/lib/turns.ts, ohne Kartenwege =
// Knicke ≥ 55°), dazu „Tour verlassen“/„zurück“ und Ziel. Neben der Tour rechnet lib/navigation `step` mit den Einstellungen der App – gesperrt gilt dasselbe wie offen. Im Vordergrund sagt die Web-App an (über sayFromPage, gleiche Stimme) – hier nur im Hintergrund.
// Dieselbe Rechnung füllt die Live-Aktivität auf dem Sperrbildschirm (src/activity.ts, nur iPhone), auch ohne Ansagen.
import { setAudioModeAsync, setIsAudioActiveAsync } from 'expo-audio';
import * as Speech from 'expo-speech';
import { cumulativeDistances, distance, matchRoute, type LatLng } from '../../app/src/lib/geo';
import { initialNav, OFF_SHOW, step, type HintSettings, type NavState } from '../../app/src/lib/navigation';
import { findBends, nextGuide, sampleRoute, type Bend, type Guide, type Samples } from '../../app/src/lib/turns';
import { arriveStep, gateFor, lastPass, newGate, passAlong, ROUND_AT, type ArriveGate } from '../../app/src/lib/arriveGate';
import { OFF_TITLE, SAY, sayMore, sayOff, sayTurn, sayTurnBack, sayWay } from '../../app/src/lib/spoken';
import { blindStep, type Blind } from '../../app/src/lib/leaveBlind';
import { BACK_AT, offAt, type Rejoin } from '../../app/src/lib/rejoin';
import { turnLeave, turnOn, turnStep, type TurnBack } from '../../app/src/lib/turnBack';
import { wayStep, type SideLine, type WayRun } from '../../app/src/lib/wayRide';
import { isBike, isFoot, type Sport } from '../../app/src/lib/sport';
import { isShortLap } from '../../app/src/lib/lapRules';
import { activityFree, activityGuide, activityOff, activityPlus, activityStop, activityTour } from './activity';
import { lapFix, lapGoalOn, lapping } from './laps';
import type { Loc } from './location';
import { backOf, backTurn, clearGuide, fallsAgain, fallSay, guideFor, markBends, takeGuide, type GuideMsg } from './same';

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
  route?: { id: string; points: [number, number][]; cumulative: number[]; length: number; /** Stelle der Seite auf der Tour (m) */ along?: number | null; /** vor dem Neulegen des Wegs schon gegangen (m) */ plus?: number } | null;
  /** Warnung „Tour verlassen“ wie in der App eingestellt (null = aus, fehlt = alte Seite); `say` = Ansagen an */
  warn?: (HintSettings & { say: boolean }) | null;
  /** beim Verlassen „Umdrehen“ ansagen (app/src/lib/turnBack); fehlt = alte Seite, dann nur die Warnung ab der Grenze */
  turn?: boolean;
  /** auf einem anderen Weg als der Tour (app/src/lib/leaveWay): keine Abbiegehinweise, bis man wieder auf ihr ist; `to` = Einstieg des Wegs voraus (m), null = umdrehen. Neue Seiten schicken das mit {type:'guide'} (src/same.ts) */
  mute?: { to: number | null; from?: number } | null;
  /** andere Varianten der Etappe, auf die umgestellt werden darf (app/src/lib/wayLive) – ganzer Weg der Etappe */
  ways?: { id: string; /** null = Hauptweg */ title: string | null; points: [number, number][] }[] | null;
  /** Name des gewählten Wegs, null = Hauptweg */
  wayTitle?: string | null;
};

/** Voreinstellung der App (lib/types `defaultSettings`) – für eine Seite, die ihre Einstellungen noch nicht mitschickt */
const WARN: HintSettings = { tolerance: 300, edge: false, off: true, far: true, reminderMinutes: 5 };
let warn: NavMsg['warn'];
let turnOk: boolean | undefined;
/** auf einem anderen Weg als der Tour (app/src/lib/leaveBlind) */
let blind: Blind | null = null;
/** Rückweg zur Tour, den die Seite zuletzt berechnet hat */
let back: Rejoin | null = null;
/** Tour verlassen – läuft auch mit, solange die App offen ist und selbst spricht (sonst käme es gesperrt noch einmal) */
let turn: TurnBack | undefined;

/** andere Wege der Etappe (Titel null = Hauptweg) */
type Side = SideLine & { title: string | null };
let sides: Side[] = [];
let way: WayRun | undefined;
/** Name des Wegs, nach dem gerade geführt wird */
let title: string | null = null;
/** … seine Kennung (null = Weg der Seite) und die Länge des Wegs der Seite */
let wayId: string | null = null;
let pageLen = 0;
/** hier gesperrt umgestellt: die Seite weiß es noch nicht */
let moved = false;

/** Stelle auf der Tour `m` (m) bei der Messung `t`; `plus` = vor dem Neulegen des Wegs schon gegangen (m) */
export type AlongMsg = { id: string; m: number; t: number; plus?: number };

type Nav = { id: string; points: LatLng[]; cumulative: number[]; length: number; samples: Samples; bends: Bend[]; voice: boolean; en: boolean; fast: boolean; /** Rad: keine Kurven ohne Abzweigung (wie hooks/useGuide) */ calm: boolean; radius: number; /** von A nach B: nach dem Ziel wird nicht mehr geführt (lib/arrival `guideDone`) */ oneWay: boolean; gate: ArriveGate; /** kurze Runde: Rundenzeit statt „Ziel erreicht“ */ short: boolean };

let voiceId: string | undefined;

const FAST = ['rad', 'mtb', 'rennrad', 'ski', 'telemark'];
let nav: Nav | null = null;
const said = new Set<string>();
/** Stelle, Abstand, Anfahrt zum Start und Warnstufe – derselbe Stand wie `nav` in der App */
let at: NavState = initialNav;
/** Zeit der letzten Messung hier */
let lastTime = 0;
/** … der letzten bei gesperrtem Handy */
let lockedTime = 0;

/** Strecke auf der Tour (m) für die Gruppentour im Hintergrund (src/groupLive.ts) – nur, wenn gerade diese Tour geführt wird. Die Gruppe kennt nur die Tour,
 *  geführt wird eine Etappe davon („<Tour>#0“) – bis Bau 26/22 passte das nie, die Strecke der anderen blieb gesperrt stehen. */
export const guideAlong = (routeId: string) => (nav && (nav.id === routeId || nav.id.startsWith(`${routeId}#`)) ? at.along ?? null : null);
/** Stelle auf der Tour für die Ansagen der Einheit (src/workout.ts): wie in der App (hooks/useSessionCoach) nicht weit abseits, sonst null */
export const guideOn = (routeId: string) => (nav?.id === routeId && at.status !== 'far' ? at.along ?? null : null);
/** Stelle für die Warnung vor Dunkelheit (src/dark.ts): `len` = Länge des Wegs der Seite, `way` = gesperrt gewählter Weg, `done` = am Ziel oder noch auf dem Weg zum Start */
export const guideNow = () => (nav ? { id: nav.id, len: pageLen, way: wayId, along: at.along, done: nav.gate.arrived || !!at.approach } : null);
let saidAt = 0;
/** wann die Hülle zuletzt etwas angesagt hat (ms) – der Coach hält Abstand zum Abbiegen */
export const lastSaidAt = () => saidAt;

export function setNav(m: NavMsg) {
  voiceId = m.voiceId;
  warn = m.warn;
  turnOk = m.turn;
  const same = m.on && nav?.id === m.route?.id;
  // alte Seite; neue schicken es mit {type:'guide'}
  if (m.mute !== undefined) blind = m.mute ? { ...(same && blind?.to === m.mute.to ? blind : {}), on: m.mute.from ?? 0, to: m.mute.to } : null;
  if (!m.on) {
    nav = blind = back = null;
    lockedTime = 0;
    clearGuide();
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
  // gesperrt auf eine Variante umgestellt: meldet die Seite danach ihren Weg, gilt der
  if (nav?.id === m.route.id && !(moved && Math.abs(nav.length - m.route.length) >= 1)) {
    nav.voice = m.voice !== false;
    nav.en = m.lang === 'en';
    nav.fast = FAST.includes(m.sport ?? '');
    nav.calm = isBike(m.sport as Sport);
    if (m.route.plus != null) activityPlus(m.route.plus);
    return;
  }
  const points = m.route.points.map(([lat, lng]) => ({ lat, lng }));
  const samples = sampleRoute(points, m.route.cumulative);
  sides = (m.ways ?? []).map((w) => sideLine(w.id, w.title, w.points.map(([lat, lng]) => ({ lat, lng }))));
  way = undefined;
  title = m.wayTitle ?? null;
  wayId = null;
  pageLen = m.route.length;
  moved = false;
  if (m.mute === undefined) blind = null;
  back = null;
  nav = {
    id: m.route.id, points, cumulative: m.route.cumulative, length: m.route.length, samples, bends: markBends(findBends(samples), guideFor(m.route.id, m.route.length)), voice: m.voice !== false, en: m.lang === 'en', fast: FAST.includes(m.sport ?? ''), calm: isBike(m.sport as Sport),
    // Ankunft wie in der App (lib/arriveGate): Radius 40 m zu Fuß, sonst 80 m
    radius: isFoot((m.sport ?? 'wandern') as Sport) ? 40 : 80,
    gate: newGate(m.route.id, m.startedAt ?? Date.now(), m.route.length),
    oneWay: distance(points[0], points[points.length - 1]) > ROUND_AT,
    short: isShortLap({ points, length: m.route.length }, m.sport as Sport | undefined),
  };
  said.clear();
  turn = undefined;
  activityPlus(m.route.plus ?? 0);
  // mitten auf der Tour (Punkt eingebaut, App neu gestartet): dort weiter, nicht vom Start aus suchen (Hin- und Rückweg auf demselben Pfad)
  const along = m.route.along ?? 0;
  at = along ? { ...initialNav, along } : initialNav;
  const g = nextGuide(samples, nav.bends, [], along, nav.length, nav.calm);
  activityGuide(g, phrase(g, nav.en), along, nav.length, 0, nav.en, false);
  audio();
}

/** {type:'guide'} der Seite: was sie über die Tour weiß und hier fehlt (src/same.ts) */
export function setGuide(m: GuideMsg) {
  if (!takeGuide(m) || !nav || wayId || !guideFor(nav.id, pageLen)) return;
  nav.bends = markBends(nav.bends, m);
  // Stand der Seite von vor dem Sperren (Zeitgeber, Kachel-Antwort bei eingefrorener Seite): hier wurde schon weitergerechnet
  if (m.t && m.t < lockedTime - 5000) return;
  const l = m.leave;
  blind = l && blind?.on === l.on && blind.to === l.to ? { ...blind, ...l } : l;
  back = backOf(m.back);
  if (m.turn) turn = m.turn;
}

/** Kennung des Wegs der Seite, solange gesperrt ein anderer gilt */
const PAGE = 'seite';
const sideLine = (id: string, title: string | null, points: LatLng[]): Side => ({ id, title, points, cumulative: cumulativeDistances(points) });

/** Gesperrt auf eine Variante gelaufen: ab hier nach ihr führen. Die Seite stellt beim Aufwachen mit denselben Punkten genauso um (lib/tracking) */
function moveTo(n: Nav, to: Side, along: number): Nav {
  const length = to.cumulative[to.cumulative.length - 1], samples = sampleRoute(to.points, to.cumulative);
  sides = [...sides.filter((s) => s.id !== to.id), { id: wayId ?? PAGE, title, points: n.points, cumulative: n.cumulative }];
  const g = n.gate, next: Nav = { ...n, points: to.points, cumulative: to.cumulative, length, samples, bends: to.id === PAGE ? markBends(findBends(samples), guideFor(n.id, pageLen)) : findBends(samples), gate: { ...newGate(n.id, g.startedAt, length), left: g.left, out: g.out } };
  title = to.title;
  wayId = to.id === PAGE ? null : to.id;
  said.clear();
  way = undefined;
  blind = back = null;
  moved = true;
  turn = { id: n.id, len: length, phase: 'on' };
  at = { ...initialNav, along, peak: along };
  return (nav = next);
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
  if (!!at.approach !== approach) at = { ...at, approach: approach || undefined, approachOn: undefined, ...(approach ? {} : { status: 'on' as const, outsideCount: 0 }) };
}

/** Stelle der Seite auf der Tour: sie erkennt mehr (umgedreht auf gemeinsamem Hin-/Rückweg, abgekürzt) – gilt, solange hier nichts Neueres gezählt ist */
export function setAlong(a: AlongMsg | null | undefined) {
  if (nav && a?.id === nav.id) activityPlus(a.plus ?? 0);
  // weiteste Stelle (Gehrichtung auf gemeinsamem Hin-/Rückweg) bleibt, solange beide dasselbe zählen
  if (nav && a && a.id === nav.id && a.t >= lastTime && a.m !== at.along) at = { ...at, along: a.m, peak: a.m };
}

/** Neuer Standort. `background` = Bildschirm aus bzw. App nicht offen → selbst ansagen. */
export function guideStep(l: Loc, background: boolean) {
  let n = nav;
  if (!n) return;
  const speak = background && n.voice;
  const pos = { lat: l.coords.latitude, lng: l.coords.longitude };
  const en = n.en;
  lastTime = l.timestamp;
  if (background) lockedTime = l.timestamp;
  // von A nach B angekommen und weiter unterwegs: wie in der App keine Führung, kein „neben der Tour“ mehr
  if (n.oneWay && n.gate.arrived) {
    at = { status: 'on', along: n.length, outsideCount: 0 };
    if (distance(pos, n.points[n.points.length - 1]) > OFF_SHOW) activityFree();
    return;
  }
  // auf einer Variante der Etappe: gleiche Regel wie in der App (lib/wayRide)
  const here0 = { ...pos, accuracy: l.coords.accuracy, time: l.timestamp };
  const off0 = sides.length && !at.approach ? matchRoute(pos, n.points, n.cumulative, at.along ?? 0)?.distance : undefined;
  const w = off0 == null ? null : wayStep(way, n, sides, here0, off0, { foot: n.radius === 40 });
  way = w?.state;
  if (w?.hit) {
    const to = sides.find((s) => s.id === w.hit!.id)!, t = sayWay(to.title);
    n = moveTo(n, to, w.hit.along);
    if (background && n.voice) say(en ? t.en : t.de, en);
  }
  // ohne bisherige Stelle ab dem Start suchen (lib/navigation step): bei Runden liegt das Ende am Start – sonst stand die
  // Live-Aktivität nach 1 s auf „Ziel erreicht“, 0 m (Nutzer 16.12.)
  const r = step(at, { ...pos, accuracy: l.coords.accuracy, time: l.timestamp }, n, warn ?? WARN);
  if (!r.match) return;
  at = r.state;
  const off = at.distance ?? 0;
  const told = turn?.told, info = guideFor(n.id, pageLen);
  const fix = { ...pos, accuracy: l.coords.accuracy, time: l.timestamp }, allow = () => !!turnOk && !at.approach;
  // auf einem anderen Weg: hier ohne Kacheln weitergezählt, bis man am Einstieg bzw. nach dem Umdrehen wieder auf der Tour ist
  if (blind) blind = blindStep(blind, fix, at.along ?? 0, off);
  const tb = turnOk == null || (w?.hold && !w.hit) ? null : turnStep(turn, n, fix, off, { foot: n.radius === 40, left: !!blind, allow });
  if (tb) turn = tb.state;
  // Weg voraus bzw. doch nicht genommen (nur neue Seiten: von alten weiß man nicht, ob „Umdrehen“ schon kam)
  const tl = tb && info && blind ? turnLeave(turn, n, { left: true, ahead: blind.to != null, lost: blind.lost }, fix, off, allow) : null;
  if (tl) turn = tl.state;
  const ev = tl?.event ?? tb?.event;
  if (ev && background && warn?.say && warn.off) {
    const t = ev === 'back' ? SAY.back : sayTurnBack();
    say(en ? t.en : t.de, en);
  }
  // Warnung nur, wenn sie in der App an ist – mit deren Abstand, Texten und Erinnerung
  if (warn !== null && background && (warn ? warn.say : n.voice))
    for (const a of r.alerts) {
      if ((a === 'off' || a === 'back') && (told || turn?.told)) continue; // schon gesagt (wie lib/tracking)
      const t = a === 'back' ? SAY.back : sayOff(OFF_TITLE[a], off);
      say(en ? t.en : t.de, en);
    }
  const move = (along: number) => void (at = { ...at, along, peak: along });
  const was = n.gate;
  if (!at.approach) n.gate = arriveStep(was, { ...pos, time: l.timestamp, accuracy: l.coords.accuracy }, n, at.along ?? 0, off, n.radius);
  if (n.gate.arrived && !was.arrived) move(n.length);
  else if (n.gate.passes > was.passes) {
    // Acht: durchs Ziel, aber noch nicht fertig (wie lib/tracking)
    const along = passAlong(n.gate, n, n.radius, at.along ?? 0);
    move(along);
    const more = sayMore(n.length - along);
    if (speak && !n.short && !lapping() && !lapGoalOn()) say(en ? more.en : more.de, en);
  }
  // Runden: Zeit ansagen, danach die Tour von vorn führen (sonst hinge die Stelle am Ziel fest)
  const lap = lapFix(l, n, at.along ?? 0, off, lastPass(n.gate, n, n.radius));
  if (lap?.say && background) say(lap.say, lap.en);
  if (lap?.restart != null) {
    if ((at.along ?? 0) > n.length / 2) move(lap.restart);
    n.gate = newGate(n.id, n.gate.startedAt, n.length);
    if (!n.short) (said.clear(), fallsAgain(l.timestamp));
  }
  const noFinish = n.short || lapping() || lapGoalOn();
  const once = (key: string, text: string) => {
    if (said.has(key)) return;
    said.add(key);
    if (speak) say(text, en);
  };

  // abseits zeigen und Abbiegungen auslassen wie der Chip oben in der App (weit weg gestartet: Weg zum Start)
  const along = at.along ?? 0;
  const here = n.gate.arrived && !was.arrived; // Zielkreis (Rad 80 m) reicht weiter als OFF_SHOW
  // Rückweg der Seite: dessen Abzweigungen, bis man wieder auf der Tour ist (wie hooks/useRejoin)
  if (back && (back.near ? !blind : off <= BACK_AT && !blind && !(back.block && along < (back.at ?? 0) - BACK_AT))) back = null;
  const bt = back && backTurn(back, pos, n.calm ? 60 : 25);
  if (bt && !said.has(bt.key)) {
    said.add(bt.key);
    const t = sayTurn(bt.guide, null);
    if (background && info?.voice) say(en ? t.en : t.de, en);
  }
  // wie offen: solange „Umdrehen“ steht, man auf einem anderen Weg ist oder ein Rückweg gilt, schweigt die Tour
  // weitergegangen und nur noch knapp daneben (GPS, Radweg neben der Straße): wieder ansagen, sonst bliebe es für den Rest still
  const tn = turnOn(turn, n), quiet = !!tn?.told && (tn.phase !== 'go' || off > offAt(l.coords.accuracy));
  if ((off > OFF_SHOW || blind || back || quiet) && !here) return activityOff(off, along, n.length, en, !!at.approach);
  const fall = info && fallSay(info, wayId, along, off, l.coords.speed, n.fast, background);
  if (fall) say(en ? fall.en : fall.de, en);

  const g = nextGuide(n.samples, n.bends, [], along, n.length, n.calm);
  const far = n.fast ? 300 : 120, near = n.fast ? 60 : 25;
  activityGuide(g, phrase(g, en), along, n.length, near, en, n.gate.arrived && !noFinish);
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
