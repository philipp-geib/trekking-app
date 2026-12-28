// Einheit + Strecke in einer Stimme (Nutzer 22.12.: „sagen, was zu tun ist“, ohne KI): Start, Anstiege der Tour passend zum
// laufenden Schritt, Dosierung, Abfahrt, Hälfte/letzte Kilometer, eigenes Tempo ohne Messgerät.
// Rein (kein React, kein Netz, keine Uhr) und nur mit relativen Importen: dieselbe Datei rechnet in der Seite (Vordergrund)
// und in der Hülle bei gesperrtem Bildschirm (ios-shell, wie turns.ts). Test: __tests__/sessionCoachRules.test.ts.
// Die Schritt-Wechsel nach Zeit bleiben im Zeitplan (`cueSchedule`); hier kommt dazu, was vom Ort abhängt.
// Nicht nerven: Mindestabstand zu jedem anderen Satz, je Anlass genau einmal, bergab nie antreiben, „Gemütlich“ nie antreiben,
// Kraft am Anstieg in Prozent passend zur Einheit (Nutzer 26.12.; löst „nie Prozent“ ab), mit Messgerät dazu Puls bzw. Watt. „Zu schnell“/„genau richtig“ nur,
// wenn es sich verlässlich messen lässt – sonst schweigen.
// Eigenständig (nur `spoken`, `fuelRules`): diese Datei wird mit der Hülle ins öffentliche Bau-Repo gespiegelt (ios-shell/scripts/sync-public.sh) –
// deshalb eigene kleine Typen/Helfer statt Importen aus workoutGuideRules/trainer (gleiche Form, strukturell verträglich).
import { DRINK_EVERY, FUEL_FROM } from './fuelRules';
import type { Spoken } from './spoken';

type Zone = 1 | 2 | 3 | 4 | 5;
type Range = { from: number; to: number };
/** Schritt mit Zeiten ab Start der Einheit (ms) – Form von `GuideStep` (workoutGuideRules) */
export type CoachStep = { kind: 'warm' | 'work' | 'rest' | 'cool' | 'steady'; min: number; zone: Zone; from: number; to: number; rep?: { n: number; of: number } };
type GuideStep = CoachStep;

function guideAt(steps: CoachStep[], ms: number): { index: number; step: CoachStep; into: number; left: number; done: boolean } | null {
  if (!steps.length) return null;
  const end = steps[steps.length - 1];
  const t = Math.max(0, ms);
  if (t >= end.to) return { index: steps.length - 1, step: end, into: end.to - end.from, left: 0, done: true };
  const index = steps.findIndex((x) => t < x.to);
  const step = steps[index];
  return { index, step, into: t - step.from, left: step.to - t, done: false };
}
/** „4 Minuten“, „1 Minute“, „30 Sekunden“ (wie workoutGuideRules `spokenDur`) */
function spokenDur(min: number): Spoken {
  const sec = Math.round(min * 60);
  if (sec % 60 === 0) {
    const m = sec / 60;
    return { de: `${m} ${m === 1 ? 'Minute' : 'Minuten'}`, en: `${m} ${m === 1 ? 'minute' : 'minutes'}` };
  }
  return { de: `${sec} Sekunden`, en: `${sec} seconds` };
}

export type CoachClimb = { /** Beginn/Ende auf der Tour (m) */ start: number; end: number; length: number; gain: number; /** Schnitt in % */ grade: number; /** Stelle (m), an der die halben Höhenmeter geschafft sind (fehlt = halbe Länge) */ half?: number };

export type CoachPlan = {
  bike: boolean;
  steps: GuideStep[];
  /** Tour in der Navigation: Länge (m, 0 = ohne Tour) und ihre Anstiege */
  length: number;
  climbs: CoachClimb[];
  /** wird in Runden gefahren: Anstiege kommen wieder, „letzter Anstieg“ stimmt nicht */
  laps?: boolean;
  /** Angaben der Einheit für den Start-Satz */
  title: string;
  min: number;
  hm?: number;
  /** woran sich die Kraft misst */
  by: 'pw' | 'hr' | 'feel';
  hr?: Range[];
  pw?: Range[];
  /** Art „Gemütlich“: nie antreiben */
  calm?: boolean;
  /** „nur Schritte“: Strecke, Dosierung und Lob entfallen – der Anstieg voraus bleibt */
  brief?: boolean;
  /** eigenes Tempo auf der Ebene (km/h, Spanne) – nur mit genug Touren der Sportart */
  ownFlat?: [number, number];
  /** eigenes Steigtempo (Höhenmeter je Stunde, Spanne) – nur mit genug gemessenen Anstiegen der Sportart */
  ownUp?: [number, number];
  /** Essen unterwegs: Minuten der Einheit, verteilt auf das, was man dabeihat (lib/fuelRules `eatTimes`) – fehlt/leer = keine Ansage */
  eats?: number[];
};

export type CoachState = { said: string[]; /** letzter Satz (ms der Einheit) – auch Schritt-Wechsel und Abbiegen zählen (`coachSpoke`) */ lastAt: number; /** laufender Anstieg (`coachSee`) */ climb?: ClimbTrack; /** Stelle vor ~20 s; `back` = es geht rückwärts */ way?: { along: number; at: number; back?: boolean }; /** gefahrene Runden */ lap?: number };
/** seit wann man in diesem Anstieg und Schritt ist (`along` = Einstieg), Messpunkte fürs Steigtempo, und wie lange das Tempo schon gleich beurteilt wird (`v`: 1 zu schnell, 0 genau richtig) */
export type ClimbTrack = { i: number; at: number; along: number; step: number; base: UpMark; next: UpMark; v: 0 | 1 | null; since: number };
type UpMark = { at: number; ele: number | null };
export const newCoach = (): CoachState => ({ said: [], lastAt: -Infinity });
/** ein anderer Satz wurde gesprochen (Schritt-Wechsel, Abbiegen) – hält den Mindestabstand */
export const coachSpoke = (s: CoachState, elapsed: number): CoachState => ({ ...s, lastAt: Math.max(s.lastAt, elapsed) });

export type CoachNow = { /** aktive Zeit der Einheit (ms) */ elapsed: number; /** Stelle auf der Tour (m), null = keine/abseits */ along: number | null; /** geglättetes Tempo (km/h) */ kmh: number | null; /** Steigung der letzten ~200 m in % */ grade: number | null; /** Höhe der Tour an dieser Stelle (m) */ ele?: number | null; /** Puls / Leistung gerade, fehlt ohne frischen Wert */ hr?: number | null; pw?: number | null };
export type CoachSay = { key: string; say: Spoken; state: CoachState };

/** Mindestabstand zwischen zwei Sätzen (ms) */
export const COACH_GAP = 45000;
/** Vorlauf vor einem Anstieg: etwa 30 s nach dem eigenen Tempo (Rad schnell ~300 m, zu Fuß 50–100 m) */
export function leadM(bike: boolean, kmh: number | null): number {
  const v = kmh && kmh > 1 ? kmh / 3.6 : bike ? 7 : 1.2;
  const m = v * 30;
  return bike ? Math.min(400, Math.max(150, m)) : Math.min(100, Math.max(50, m));
}
/** außer Anstieg und Abfahrt höchstens ein Satz je 5 Minuten im Schnitt */
const CALM_EVERY = 300000;
const CLIMB_KEY = /^(pre|fast|good|half|last|top|down|on)-/;
/** „letzter langer Anstieg“: ab so vielen Höhenmetern; das Essen davor kommt 15–20 min früher */
const LONG_CLIMB = 150, EAT_LEAD = [15, 20] as const;
const DOWN = -4;

const de = (n: number, d = 0) => n.toFixed(d).replace('.', ',');
const en1 = (n: number, d = 0) => n.toFixed(d);
/** „300 Metern“ / „1,2 Kilometer“ */
function dist(m: number, dative = false): Spoken {
  if (m < 950) {
    const r = Math.max(50, Math.round(m / 50) * 50);
    return { de: `${r} ${dative ? 'Metern' : 'Meter'}`, en: `${r} meters` };
  }
  const km = m / 1000, d = km < 10 && Math.abs(km - Math.round(km)) > 0.05 ? 1 : 0;
  const one = d === 0 && Math.round(km) === 1;
  return { de: `${de(km, d)} ${dative && !one ? 'Kilometern' : 'Kilometer'}`, en: `${en1(km, d)} ${one ? 'kilometer' : 'kilometers'}` };
}
/** „etwa 1 Stunde 20“ */
function about(min: number): Spoken {
  // kurze Zeiten auf die Minute, längere auf 5 Minuten
  const m = min < 15 ? Math.max(1, Math.round(min)) : Math.round(min / 5) * 5, h = Math.floor(m / 60), r = m % 60;
  if (!h) return { de: `etwa ${m} Minuten`, en: `about ${m} minutes` };
  return { de: `etwa ${h} ${h === 1 ? 'Stunde' : 'Stunden'}${r ? ` ${r}` : ''}`, en: `about ${h} ${h === 1 ? 'hour' : 'hours'}${r ? ` ${r}` : ''}` };
}
const join = (...p: (Spoken | null | undefined | false)[]): Spoken => {
  const l = p.filter((x): x is Spoken => !!x);
  return { de: l.map((x) => x.de).join(' '), en: l.map((x) => x.en).join(' ') };
};

const PACE: Record<Zone, Spoken> = { 1: { de: 'ganz locker', en: 'very easy' }, 2: { de: 'locker', en: 'easy' }, 3: { de: 'zügig', en: 'brisk' }, 4: { de: 'hart', en: 'hard' }, 5: { de: 'sehr hart', en: 'very hard' } };
export const paceWord = (z: Zone): Spoken => PACE[z];

const hard = (s: GuideStep) => s.kind === 'work' || (s.kind === 'steady' && s.zone >= 3);
const works = (p: CoachPlan) => p.steps.filter((s) => s.kind === 'work');

/** Start: was heute dran ist und wie lang – ersetzt die erste Ansage des Zeitplans */
export function coachStart(p: CoachPlan): Spoken {
  const w = works(p);
  const warm = p.steps[0]?.kind === 'warm' ? p.steps[0] : null;
  const first: Spoken = warm ? { de: `Erst ${spokenDur(warm.min).de} aufwärmen.`, en: `Warm up for ${spokenDur(warm.min).en} first.` } : p.calm ? { de: p.bike ? 'Roll entspannt los.' : 'Geh entspannt los.', en: 'Start relaxed.' } : { de: 'Fang ruhig an.', en: 'Start easy.' };
  if (w.length) {
    const n = w.length, d = spokenDur(w[0].min), same = w.every((x) => x.min === w[0].min && x.zone === w[0].zone);
    const rest = p.steps.find((s) => s.kind === 'rest');
    const times = n === 1 ? { de: 'einmal', en: 'once' } : n === 2 ? { de: 'zweimal', en: 'twice' } : { de: `${n}-mal`, en: `${n} times` };
    const block: Spoken = same
      ? { de: `Heute ${times.de} ${d.de} ${PACE[w[0].zone].de}${rest && n > 1 ? `, dazwischen ${spokenDur(rest.min).de} locker` : ''}.`, en: `Today ${times.en} ${d.en} ${PACE[w[0].zone].en}${rest && n > 1 ? `, with ${spokenDur(rest.min).en} easy in between` : ''}.` }
      : { de: `Heute ${n} harte Abschnitte.`, en: `Today ${n} hard efforts.` };
    return join(block, first);
  }
  const main = p.steps.find((s) => s.kind === 'steady') ?? p.steps[0];
  const pace = PACE[main?.zone ?? 2];
  const t = about(p.min);
  const what: Spoken = p.length > 0
    ? { de: `Heute ${dist(p.length).de} ${pace.de}${p.hm && !p.bike ? `, ${Math.round(p.hm / 50) * 50} Höhenmeter` : ''}, ${t.de}.`, en: `Today ${dist(p.length).en} ${pace.en}${p.hm && !p.bike ? `, ${Math.round(p.hm / 50) * 50} meters of climbing` : ''}, ${t.en}.` }
    : { de: `Heute ${t.de.replace('etwa ', '')} ${pace.de}.`, en: `Today ${t.en.replace('about ', '')} ${pace.en}.` };
  return join(what, first);
}

// ── Anstiege (Nutzer 26.12.): davor · Tempo · Hälfte · kurz vor oben · oben ──
// Eine Fassung für die Einheit (Seite + Hülle) und den Coach ohne Einheit (lib/coach). `k` = der wievielte Anstieg mit diesem Satz: wählt die Variante,
// so wechseln sie sich ab und Seite und Hülle kommen ohne Zufall auf dieselbe.

const pick = (k: number, l: Spoken[]): Spoken => l[((k % l.length) + l.length) % l.length];
const hmSay = (m: number): Spoken => {
  const r = Math.max(10, Math.round(m / 10) * 10);
  return { de: `${r} Höhenmeter`, en: `${r} meters of climbing` };
};
const NUM_DE = ['', 'ein', 'zwei', 'drei'], NUM_EN = ['', 'one', 'two', 'three'];

/** „Gleich Anstieg 1 von 2, 180 Höhenmeter. Geh ihn mit 80 Prozent an, Puls um 150.“ `i` ab 0 */
export function climbPre(k: number, i: number, n: number, gain: number, pct: number, extra?: Spoken | null): Spoken {
  const h = hmSay(gain), x = extra ? { de: `, ${extra.de}`, en: `, ${extra.en}` } : { de: '', en: '' };
  const [a, b] = [i + 1, n];
  const head = n < 2
    ? pick(k, [{ de: `Gleich ein Anstieg, ${h.de}.`, en: `Climb coming up, ${h.en}.` }])
    : pick(k, [
        { de: `Gleich Anstieg ${a} von ${b}, ${h.de}.`, en: `Climb ${a} of ${b} coming up, ${h.en}.` },
        { de: `Anstieg ${a} von ${b} kommt, ${h.de}.`, en: `Here comes climb ${a} of ${b}, ${h.en}.` },
        { de: `Jetzt kommt Anstieg ${a} von ${b}, ${h.de}.`, en: `Next is climb ${a} of ${b}, ${h.en}.` },
      ]);
  const how = pct >= 75
    ? pick(k, [
        { de: `Geh ihn mit ${pct} Prozent an${x.de}.`, en: `Take it at ${pct} percent${x.en}.` },
        { de: `${pct} Prozent sind genau richtig${x.de}.`, en: `${pct} percent is just right${x.en}.` },
        { de: `Gleichmäßig hoch mit ${pct} Prozent${x.de}.`, en: `Steady up at ${pct} percent${x.en}.` },
      ])
    : pick(k, [
        { de: `Geh ihn locker mit ${pct} Prozent an${x.de}.`, en: `Take it easy at ${pct} percent${x.en}.` },
        { de: `${pct} Prozent reichen${x.de}.`, en: `${pct} percent is enough${x.en}.` },
        { de: `Ganz ruhig hoch mit ${pct} Prozent${x.de}.`, en: `Nice and easy up at ${pct} percent${x.en}.` },
      ]);
  return join(head, how);
}
export const climbFast = (k: number): Spoken =>
  pick(k, [
    { de: 'Etwas ruhiger. Spar dir Kraft für oben.', en: 'A bit easier. Save some energy for the top.' },
    { de: 'Nimm etwas raus. Oben brauchst du noch Kraft.', en: 'Back off a little. You will need energy at the top.' },
    { de: 'Etwas langsamer. Der Anstieg ist noch lang.', en: 'Slow down a little. There is still a long way up.' },
  ]);
export const climbGood = (k: number): Spoken =>
  pick(k, [
    { de: 'Genau richtig. Bleib bei diesem Tempo, nicht schneller werden.', en: 'Just right. Keep this pace, no faster.' },
    { de: 'Das passt. Halte genau dieses Tempo.', en: 'That works. Hold exactly this pace.' },
    { de: 'Gutes Tempo. So kommst du mit Kraft oben an.', en: 'Good pace. You will reach the top with energy left.' },
  ]);
export function climbHalf(k: number, left: number): Spoken {
  const h = hmSay(left);
  return pick(k, [
    { de: `Hälfte geschafft, noch ${h.de}.`, en: `Halfway up, ${h.en} to go.` },
    { de: `Halb oben, noch ${h.de}.`, en: `Half the climb is done, ${h.en} left.` },
    { de: `Die Hälfte liegt hinter dir, noch ${h.de}.`, en: `Half of it is behind you, ${h.en} to go.` },
  ]);
}
/** `easy` = Erholung bzw. „Gemütlich“: kein Durchhalten, nur sagen, wie weit es noch ist */
export function climbLast(k: number, left: number, easy: boolean): Spoken {
  const d = dist(left);
  return pick(k, easy
    ? [
        { de: `Gleich bist du oben. Nur noch ${d.de}.`, en: `Nearly at the top. Only ${d.en} to go.` },
        { de: `Fast oben, noch ${d.de}. Bleib ganz ruhig.`, en: `Almost there, ${d.en} left. Stay relaxed.` },
        { de: `Noch ${d.de} bis oben. Lass dir Zeit.`, en: `${d.en} to the top. Take your time.` },
      ]
    : [
        { de: `Halte durch, gleich hast du es geschafft. Nur noch ${d.de}.`, en: `Hang in there, you are nearly done. Only ${d.en} to go.` },
        { de: `Bleib dran, du bist fast oben. Noch ${d.de}.`, en: `Keep going, you are almost at the top. ${d.en} left.` },
        { de: `Gleich geschafft, nur noch ${d.de}. Zieh gleichmäßig durch.`, en: `Almost done, only ${d.en} left. Keep it steady.` },
      ]);
}
/** `ahead` = Anstiege danach (null = Runden, dann ohne Zusatz), `on` = der harte Schritt läuft noch oder der nächste Anstieg kommt gleich (dann nicht „locker weiter“) */
export function climbTop(k: number, ahead: number | null, on = false): Spoken {
  const head = pick(k, [
    { de: 'Stark, du bist oben!', en: 'Great, you made it to the top!' },
    { de: 'Geschafft, du bist oben!', en: 'Done, you are at the top!' },
    { de: 'Oben, gut gemacht!', en: 'That is the top, well done!' },
  ]);
  if (ahead == null) return on ? head : join(head, { de: 'Jetzt locker weiter.', en: 'Easy from here.' });
  const n = ahead <= 3 ? { de: NUM_DE[ahead], en: NUM_EN[ahead] } : { de: String(ahead), en: String(ahead) };
  const more: Spoken = ahead < 1 ? { de: 'das war der letzte Anstieg', en: 'that was the last climb' } : ahead === 1 ? { de: 'ein Anstieg kommt noch', en: 'one more climb to come' } : { de: `${n.de} Anstiege kommen noch`, en: `${n.en} more climbs to come` };
  const up = (t: string) => t[0].toUpperCase() + t.slice(1);
  return join(head, on ? { de: `${up(more.de)}.`, en: `${up(more.en)}.` } : { de: `Jetzt locker weiter, ${more.de}.`, en: `Easy from here, ${more.en}.` });
}
/** kurz vor oben: etwa eine Minute vorher (Rad 200–400 m, zu Fuß 100–200 m) */
export function lastM(bike: boolean, kmh: number | null): number {
  const v = kmh && kmh > 1 ? kmh / 3.6 : bike ? 4 : 1;
  return bike ? Math.min(400, Math.max(200, v * 60)) : Math.min(200, Math.max(100, v * 120));
}
/** ganze Reihe nur bei langen Anstiegen – kurze bekommen nur davor und oben (die Sätze brauchen Platz: je 45 s Abstand) */
export const longClimb = (bike: boolean, c: { length: number; gain: number }) => (bike ? c.length >= 1200 && c.gain >= 100 : c.gain >= 150);

/** harter Schritt, in dem Druck gewollt ist – „Gemütlich“ und Erholung nie */
const pushes = (p: CoachPlan, step: GuideStep | undefined) => !!step && hard(step) && step.zone >= 3 && !p.calm;
const PCT: Record<Zone, number> = { 1: 60, 2: 60, 3: 80, 4: 85, 5: 90 };
const zoneFor = (p: CoachPlan, step: GuideStep | undefined): Zone => (pushes(p, step) ? step!.zone : (Math.min(2, step?.zone ?? 2) as Zone));
const mid5 = (x: Range) => Math.round((x.from + x.to) / 10) * 5;
/** mit Messgerät der Wert zur Kraft: „um 170 Watt“ / „Puls um 150“ */
function gaugeSay(p: CoachPlan, zone: Zone): Spoken | null {
  const pw = p.by === 'pw' ? p.pw?.[zone - 1] : undefined;
  if (pw) return { de: `um ${mid5(pw)} Watt`, en: `around ${mid5(pw)} watts` };
  const hr = p.by === 'hr' ? p.hr?.[zone - 1] : undefined;
  return hr ? { de: `Puls um ${mid5(hr)}`, en: `heart rate around ${mid5(hr)}` } : null;
}

/** erst so lange im Anstieg wird das Tempo beurteilt (ms): der Puls hinkt nach, das Steigtempo braucht Strecke */
const JUDGE_AFTER = { pw: 30000, hr: 75000, feel: 90000 };
/** so lange muss das Urteil gleich bleiben (kurze Rampe, Kurve) */
const JUDGE_HOLD = 15000;
/** 1 = zu schnell, 0 = genau richtig, null = nicht messbar oder dazwischen (schweigen) */
function judge(p: CoachPlan, zone: Zone, push: boolean, t: ClimbTrack, n: CoachNow): 0 | 1 | null {
  const age = n.elapsed - t.at;
  if (age < JUDGE_AFTER[p.by]) return null;
  if (p.by !== 'feel') {
    const x = (p.by === 'pw' ? p.pw : p.hr)?.[zone - 1], v = p.by === 'pw' ? n.pw : n.hr;
    if (!x || !v) return null;
    const tol = p.by === 'pw' ? x.to * 0.05 : 3;
    return v > x.to + tol ? 1 : v >= x.from ? 0 : null;
  }
  if (!p.ownUp || t.base.ele == null || n.ele == null || n.ele - t.base.ele < 15) return null;
  const up = ((n.ele - t.base.ele) / (n.elapsed - t.base.at)) * 3600000, [lo, hi] = p.ownUp, mid = (lo + hi) / 2;
  if (push) return up > hi * 1.15 ? 1 : up >= mid && up <= hi * 1.1 ? 0 : null;
  return up > hi ? 1 : up >= lo * 0.6 && up <= mid ? 0 : null;
}
/** Fenster fürs Steigtempo: gemessen wird über die letzten 2,5–5 min, nicht über den ganzen Anstieg */
const UP_WINDOW = 150000;
/** Vor jedem `coachNext`: merkt, seit wann man im Anstieg ist, wie das Tempo dort passt, ob es rückwärts geht und ob eine neue Runde begann (Seite und Hülle gleich) */
export function coachSee(p: CoachPlan, s0: CoachState, n: CoachNow): CoachState {
  let s = s0;
  if (n.along != null) {
    const w = s.way;
    // Runden: zurück am Anfang → die Anstiege kommen wieder
    if (p.laps && w && n.along < w.along - p.length * 0.5) s = { ...s, lap: (s.lap ?? 0) + 1, said: s.said.filter((k) => !/^(pre|fast|good|half|last|top)-/.test(k)), way: { along: n.along, at: n.elapsed } };
    else if (!w) s = { ...s, way: { along: n.along, at: n.elapsed } };
    else if (n.elapsed - w.at >= 20000) s = { ...s, way: { along: n.along, at: n.elapsed, back: n.along < w.along - 20 } };
  }
  const i = n.along == null ? -1 : p.climbs.findIndex((c) => n.along! >= c.start && n.along! < c.end);
  if (i < 0) return s.climb ? { ...s, climb: undefined } : s;
  const g = guideAt(p.steps, n.elapsed), step = g?.index ?? -1, here = { at: n.elapsed, ele: n.ele ?? null };
  let t: ClimbTrack = s.climb?.i === i ? s.climb : { i, at: n.elapsed, along: n.along!, step, base: here, next: here, v: null, since: n.elapsed };
  // neuer Schritt: Puls und Steigtempo gehören noch zum alten → von vorn messen
  if (t.step !== step) t = { ...t, step, at: n.elapsed, base: here, next: here, v: null, since: n.elapsed };
  else if (n.elapsed - t.next.at >= UP_WINDOW) t = { ...t, base: t.next, next: here };
  const v = judge(p, zoneFor(p, g?.step), pushes(p, g?.step), t, n);
  if (v !== t.v) t = { ...t, v, since: n.elapsed };
  return t === s.climb ? s : { ...s, climb: t };
}
/** Überlässt man das Tempo gerade dem Coach (langer Anstieg, untere Hälfte, messbar)? Dann schweigt die Korrektur von `useWorkoutGuide`, sonst widersprächen sich zwei Stimmen. */
export function coachLeads(p: CoachPlan, s: CoachState, along: number | null, elapsed: number): boolean {
  const t = s.climb, c = t && p.climbs[t.i];
  // nur solange er etwas zu sagen hat („zu wenig Druck“ sagt er nie); ohne Gerät dazu die erste Zeit, in der sein Steigtempo noch entsteht
  const own = p.by === 'feel' && !!p.ownUp && !!t && elapsed - t.at < 2 * JUDGE_AFTER.feel;
  return !!t && !!c && along != null && !p.brief && longClimb(p.bike, c) && (t.v != null || own) && t.along <= c.start + c.length * 0.15 && along < (c.half ?? c.start + c.length / 2) && !s.said.includes(`fast-${t.i}`) && !s.said.includes(`good-${t.i}`);
}

/**
 * Nächster Satz für diesen Moment – höchstens einer, null = schweigen.
 * Reihenfolge = Vorrang: Anstieg (voraus, Tempo, Hälfte, kurz vor oben, oben), Abfahrt im harten Schritt, Strecke, eigenes Tempo, zu schnell.
 */
export function coachNext(p: CoachPlan, s: CoachState, n: CoachNow): CoachSay | null {
  const st = guideAt(p.steps, n.elapsed);
  if (!st || st.done) return null;
  const had = (k: string) => s.said.includes(k);
  const out = (key: string, say: Spoken): CoachSay => ({ key, say, state: { ...s, said: [...s.said, key], lastAt: n.elapsed } });
  /** Anlass vorbei, ohne dass er gesagt wurde: merken, damit er nicht verspätet kommt */
  const quiet = n.elapsed - s.lastAt < COACH_GAP;
  const speed = n.kmh && n.kmh > 1 ? n.kmh / 3.6 : null;
  const along = n.along;

  if (along != null && p.length > 0 && !s.way?.back) {
    const lead = leadM(p.bike, n.kmh), lap = s.lap ?? 0;
    for (let i = 0; i < p.climbs.length; i++) {
      const c = p.climbs[i];
      const toStart = c.start - along, before = p.climbs[i - 1], after = p.climbs[i + 1];
      // noch im vorigen Anstieg: erst oben ankommen (außer der nächste schließt direkt an)
      const early = !!before && along < before.end && c.start - before.end >= 60;
      // voraus: einmal, zwischen `lead` und dem Beginn; dringend (< 80 m) auch ohne Mindestabstand
      if (!had(`pre-${i}`) && toStart > 0 && toStart <= lead && !early && (!quiet || toStart < lead / 3)) {
        const eta = speed ? (toStart / speed) * 1000 : 0;
        const step = guideAt(p.steps, n.elapsed + eta)?.step ?? st.step, z = zoneFor(p, step);
        return out(`pre-${i}`, climbPre(i + lap * p.climbs.length, i, p.climbs.length, c.gain, PCT[z], gaugeSay(p, z)));
      }
      if (p.brief || quiet) continue;
      const ahead = p.climbs.length - i - 1;
      if (along >= c.start && along < c.end && longClimb(p.bike, c)) {
        // Varianten zählen nur die langen Anstiege, damit sich auch dort keine zweimal hintereinander wiederholt
        const k = p.climbs.slice(0, i).filter((x) => longClimb(p.bike, x)).length + lap * p.climbs.filter((x) => longClimb(p.bike, x)).length;
        const half = c.half ?? c.start + c.length / 2, left = c.end - along, near = lastM(p.bike, n.kmh);
        const t = s.climb?.i === i ? s.climb : null;
        // Tempo: einmal je Anstieg, nur im unteren Teil und nur, wenn man ihn von unten verfolgt hat
        if (t && t.v != null && n.elapsed - t.since >= JUDGE_HOLD && t.along <= c.start + c.length * 0.15 && along < half && !had(`fast-${i}`) && !had(`good-${i}`))
          return t.v ? out(`fast-${i}`, climbFast(k)) : out(`good-${i}`, climbGood(k));
        if (!had(`half-${i}`) && along >= half && along < half + c.length * 0.15 && left > near)
          return out(`half-${i}`, climbHalf(k, (c.gain / 2) * (left / Math.max(1, c.end - half))));
        if (!had(`last-${i}`) && left <= near && left > near * 0.4) return out(`last-${i}`, climbLast(k, left, p.calm || st.step.zone === 1 || st.step.kind === 'rest'));
      }
      if (!had(`top-${i}`) && ['pre', 'fast', 'good', 'half', 'last'].some((x) => had(`${x}-${i}`)) && along >= c.end && along < Math.min(c.end + 200, after?.start ?? Infinity) && !had(`pre-${i + 1}`))
        return out(`top-${i}`, climbTop(i + lap * p.climbs.length, p.laps ? null : ahead, (pushes(p, st.step) && st.left >= 60000) || (!!after && after.start - along < lead * 1.5)));
    }
  }

  // Abfahrt im harten Schritt: Sicherheit vor Plan – und danach wieder aufnehmen
  if (hard(st.step) && !p.calm) {
    const down = `down-${st.index}`, on = `on-${st.index}`;
    if (n.grade != null && n.grade <= DOWN && !had(down) && !quiet) return out(down, { de: 'Lass rollen, nach der Abfahrt geht es weiter.', en: 'Let it roll, we continue after the descent.' });
    if (had(down) && !had(on) && n.grade != null && n.grade > -1.5 && st.left >= 120000 && !quiet) {
      const left = spokenDur(Math.round(st.left / 60000));
      return out(on, { de: `Weiter ${PACE[st.step.zone].de}, noch ${left.de}.`, en: `Back to ${PACE[st.step.zone].en}, ${left.en} to go.` });
    }
  }
  if (p.brief || quiet) return null;
  // Menge: Strecke, eigenes Tempo, „zu schnell“ zusammen höchstens ein Satz je 5 Minuten im Schnitt
  if (s.said.filter((k) => !CLIMB_KEY.test(k)).length >= 1 + Math.floor(n.elapsed / CALM_EVERY)) return null;

  const inClimb = along != null && p.climbs.some((c) => along >= c.start && along < c.end);
  if (along != null && p.length > 0) {
    const left = p.length - along;
    const ahead = p.climbs.filter((c) => c.start > along).length;
    // nicht mitten im Anstieg: „Hälfte geschafft“ hieße dort etwas anderes
    if (!had('route-half') && !inClimb && along >= p.length / 2 && along < p.length * 0.6) {
      const more: Spoken | null = ahead === 0 ? null : ahead === 1 ? { de: 'Es kommt noch ein Anstieg.', en: 'One more climb to come.' } : { de: `Es kommen noch ${ahead === 2 ? 'zwei' : ahead === 3 ? 'drei' : ahead} Anstiege, heb dir Kraft auf.`, en: `${ahead} more climbs to come, save some energy.` };
      return out('route-half', join({ de: `Hälfte geschafft, noch ${dist(left).de}.`, en: `Halfway, ${dist(left).en} to go.` }, more));
    }
    const last = p.bike ? 5000 : 1000;
    if (!had('route-last') && p.length >= last * 3 && left <= last && left > last * 0.7)
      return out('route-last', join({ de: `Noch ${dist(last).de}.`, en: `${dist(last).en} to go.` }, st.step.kind === 'cool' || !hard(st.step) ? (p.bike ? { de: 'Locker ausrollen.', en: 'Spin out easy.' } : null) : null));
  }

  // Trinken und Essen (Nutzer 22.12., Richtwerte lib/fuelRules): nur bei langen Einheiten (ab 90 min), nie im harten Schritt und nie im Anstieg.
  // Essen so oft, wie man etwas dabeihat (`eats`); Trinken alle 25 min, nicht in den letzten 20 min. Nach den Sätzen zur Strecke (die hängen am Ort).
  // Zählt zur Menge oben; verpasst (> 10 min) = ausgelassen.
  if (p.min >= FUEL_FROM && !hard(st.step) && !inClimb) {
    const eats = p.eats ?? [];
    const mins = n.elapsed / 60000;
    const next = eats.findIndex((_, i) => !had(`eat-${i}`) && eats[i] > mins - 10);
    // vor dem letzten langen Anstieg: das nächste Essen 15–20 min vorziehen – nie zusätzlich
    if (next >= 0 && eats[next] > mins && n.along != null && n.kmh && n.kmh > 1) {
      const last = [...p.climbs].reverse().find((c) => c.gain >= LONG_CLIMB);
      const eta = last && last.start > n.along ? (last.start - n.along) / (n.kmh / 3.6) / 60 : null;
      if (eta != null && eta <= EAT_LEAD[1] && eta >= EAT_LEAD[0] - 10 && !had('eat-climb')) {
        const r = out('eat-climb', { de: 'Bald kommt der letzte lange Anstieg. Iss jetzt etwas.', en: 'The last long climb is coming up. Eat something now.' });
        return { ...r, state: { ...r.state, said: [...r.state.said, `eat-${next}`] } };
      }
    }
    if (next >= 0 && mins >= eats[next]) return out(`eat-${next}`, { de: 'Iss jetzt etwas und trink einen Schluck.', en: 'Eat something now and take a sip.' });
    const slot = Math.floor(mins / DRINK_EVERY);
    const nearEat = eats.some((t) => Math.abs(t - slot * DRINK_EVERY) < 10);
    if (slot >= 1 && mins - slot * DRINK_EVERY < 10 && mins <= p.min - 20 && !nearEat && !had(`fuel-${slot}`))
      return out(`fuel-${slot}`, { de: 'Trink einen Schluck, wenn du Durst hast.', en: 'Take a sip if you are thirsty.' });
  }

  // eigenes Tempo: nur eben, nur im gleichmäßigen Schritt, als Spanne
  const flat = n.grade != null && Math.abs(n.grade) < 1.5;
  if (p.by === 'feel' && p.ownFlat && flat && st.step.kind === 'steady' && st.into >= 120000) {
    const [lo, hi] = p.ownFlat.map((x) => Math.round(x));
    const verb = p.bike ? { de: 'fährst', en: 'ride' } : { de: 'bist', en: 'move at' };
    if (!had('own') && st.step.zone <= 2)
      return out('own', { de: `Auf der Ebene ${verb.de} du sonst ${lo} bis ${hi}. Heute reicht das untere Ende.`, en: `On the flat you usually ${verb.en} ${lo} to ${hi}. The lower end is enough today.` });
    if (!had('own') && st.step.zone === 3 && !p.calm)
      return out('own', { de: `Auf der Ebene ${verb.de} du sonst ${lo} bis ${hi}. Heute etwas schneller, um ${hi + 1}.`, en: `On the flat you usually ${verb.en} ${lo} to ${hi}. A bit faster today, around ${hi + 1}.` });
    // zu schnell für locker: deutlich über dem eigenen Tempo, höchstens alle 5 Minuten
    const lastFast = [...s.said].reverse().find((k) => k.startsWith('fast@'));
    if (st.step.zone <= 2 && n.kmh != null && n.kmh > p.ownFlat[1] * 1.1 && (!lastFast || n.elapsed - Number(lastFast.slice(5)) >= 300000))
      return out(`fast@${Math.round(n.elapsed)}`, { de: 'Das ist schneller als locker. Nimm etwas raus.', en: 'That is faster than easy. Back off a little.' });
  }
  return null;
}

/** Nach dem Entsperren (Seite) bzw. Sperren (Hülle) übernimmt die andere Seite: alles, was jetzt gerade dran wäre, gilt als gesagt –
 *  lieber einen Satz auslassen als ihn doppelt sprechen. */
export function coachSkip(p: CoachPlan, s: CoachState, n: CoachNow): CoachState {
  // Runden: ob inzwischen eine neue begann, weiß diese Seite nicht → alle Anstiege wieder offen, Vorbeigefahrenes meldet sich ohnehin nicht
  let said = p.laps ? s.said.filter((k) => !/^(pre|fast|good|half|last|top)-/.test(k)) : s.said;
  for (let i = 0; i < 12; i++) {
    const r = coachNext(p, { ...s, way: undefined, said, lastAt: -Infinity }, n);
    if (!r) break;
    said = r.state.said;
  }
  // mitten im Anstieg übernommen: „davor“ und Tempo hat die andere Seite gesagt – oben und Hälfte kommen weiterhin
  const c = s.climb && p.climbs[s.climb.i];
  if (c && n.along != null && n.along > c.start + 50) said = [...new Set([...said, `pre-${s.climb!.i}`, `fast-${s.climb!.i}`, `good-${s.climb!.i}`])];
  else if (c) said = [...new Set([...said, `pre-${s.climb!.i}`])];
  // Richtung ab hier neu bestimmen (die gemerkte Stelle ist alt)
  return { ...s, said, way: n.along == null ? undefined : { along: n.along, at: n.elapsed } };
}

/** Höhe der Tour an dieser Stelle (m, zwischen den Stützstellen gerechnet), null ohne Höhen */
export function eleOn(p: { cumulative: number[]; ele: (number | null)[] } | null | undefined, along: number | null): number | null {
  if (!p || along == null || !p.ele?.length) return null;
  const i = p.cumulative.findIndex((x) => x >= along);
  const b = p.ele[i < 0 ? p.ele.length - 1 : i], a = i > 0 ? p.ele[i - 1] : b;
  if (a == null || b == null) return null;
  const span = i > 0 ? p.cumulative[i] - p.cumulative[i - 1] : 0;
  return span > 0 ? a + ((b - a) * (along - p.cumulative[i - 1])) / span : b;
}

/** Steigung der letzten ~200 m an dieser Stelle der Tour in %, null ohne Höhen */
export function gradeAt(p: { cumulative: number[]; ele: (number | null)[] } | null | undefined, along: number | null, span = 200): number | null {
  if (!p || along == null || !p.ele?.length) return null;
  const eleAt = (m: number): number | null => {
    let i = p.cumulative.findIndex((x) => x >= m);
    if (i < 0) i = p.cumulative.length - 1;
    for (let k = i; k >= 0; k--) if (p.ele[k] != null) return p.ele[k]!;
    return null;
  };
  const from = Math.max(0, along - span);
  const a = eleAt(from), b = eleAt(along);
  if (a == null || b == null || along - from < 50) return null;
  return ((b - a) / (along - from)) * 100;
}

// ── Zeit der Einheit: Stehen hält an, Rollen zählt weiter ──

/** Stehen (Ampel, Rast) hält die Uhr der Einheit an – damit „noch 12 Minuten“ stimmt; Rollen bergab zählt weiter (Berater 22.12.).
 *  Gerechnet je Standort-Messung aus Ort und Zeit: dieselben Messungen ergeben in Seite und Hülle dieselbe Zeit. */
export type Stand = { /** letzte Messung */ last: number | null; lat?: number; lng?: number; /** so lange steht man gerade (ms) */ run: number; /** angehaltene Zeit gesamt (ms) */ held: number };
export type StandFix = { time: number; lat: number; lng: number; /** Tempo vom GPS in m/s (fehlt/negativ = unbekannt) */ speed?: number | null };
export const newStand = (): Stand => ({ last: null, run: 0, held: 0 });
/** erst nach 15 s Stillstand zählt es als Stehen (GPS-Zittern, kurzes Abbremsen) – wie die Auto-Pause der Tour (`PAUSE_GAP`), damit beide zusammen anhalten */
export const STAND_AFTER = 15000;
/** Im Stehen kommen in der App keine neuen Messungen (Mindestabstand 3–8 m) → seit wann steht die Uhr (Nutzer 23.12.: Tour auf Auto-Pause, Einheit zählte weiter)?
 *  Die nächste Messung rechnet dieselbe Zeit fest an (`standStep`); war man doch unterwegs (Tunnel), holt die Uhr auf. */
export const stillAt = (s: Stand | undefined, now: number): number | undefined => {
  if (s?.last == null) return undefined;
  const at = s.last + Math.max(0, STAND_AFTER - s.run);
  return now > at ? at : undefined;
};
/** Zähler einer Aufzeichnung; vor der ersten Messung ab dem letzten Punkt bzw. Start der Einheit */
export function standOf(t: { stand?: Stand; workout?: { at: number }; points: { lat: number; lng: number; time: number }[] }): Stand {
  if (t.stand) return t.stand;
  const p = t.points[t.points.length - 1];
  return p && t.workout ? { ...newStand(), last: Math.max(p.time, t.workout.at), lat: p.lat, lng: p.lng } : newStand();
}
/** Ab wann die Uhr der Einheit steht: von Hand pausiert oder Auto-Pause (früher zählt), sonst `undefined` */
export function holdAt(t: Parameters<typeof standOf>[0] & { pausedAt?: number }, now = Date.now()): number | undefined {
  return stillAt(standOf(t), t.pausedAt ?? now) ?? t.pausedAt;
}
const STAND_KMH = { bike: 3, foot: 1 };
const meters = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371000, r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * R;
};
export function standStep(s: Stand, f: StandFix, bike: boolean): Stand {
  if (s.last == null || s.lat == null || s.lng == null) return { ...s, last: f.time, lat: f.lat, lng: f.lng };
  if (f.time <= s.last) return s;
  const dt = f.time - s.last;
  const limit = bike ? STAND_KMH.bike : STAND_KMH.foot;
  const avg = (meters({ lat: s.lat, lng: s.lng }, f) / dt) * 3600;
  const gps = f.speed != null && f.speed >= 0 ? f.speed * 3.6 : null;
  // dichte Messungen: das GPS-Tempo entscheidet (der Ort zittert im Stand um einige Meter); nach einer Lücke (gesperrt, Rast) der zurückgelegte Weg
  const still = dt > 5000 || gps == null ? avg < limit : gps < limit;
  if (!still) return { last: f.time, lat: f.lat, lng: f.lng, run: 0, held: s.held };
  const run = s.run + dt;
  return { last: f.time, lat: f.lat, lng: f.lng, run, held: s.held + (run > STAND_AFTER ? Math.min(dt, run - STAND_AFTER) : 0) };
}

/** Schluss-Satz: Lob nur, wenn die Einheit wirklich erfüllt ist; vorher beendet → sachlich */
export function endSay(p: Pick<CoachPlan, 'steps'>, elapsed: number): Spoken {
  const st = guideAt(p.steps, elapsed);
  return st?.done ? { de: 'Einheit geschafft. Stark gemacht!', en: 'Workout complete. Well done!' } : { de: 'Einheit beendet.', en: 'Workout ended.' };
}
