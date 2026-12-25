// Einheit + Strecke in einer Stimme (Nutzer 22.12.: „sagen, was zu tun ist“, ohne KI): Start, Anstiege der Tour passend zum
// laufenden Schritt, Dosierung, Abfahrt, Hälfte/letzte Kilometer, eigenes Tempo ohne Messgerät.
// Rein (kein React, kein Netz, keine Uhr) und nur mit relativen Importen: dieselbe Datei rechnet in der Seite (Vordergrund)
// und in der Hülle bei gesperrtem Bildschirm (ios-shell, wie turns.ts). Test: __tests__/sessionCoachRules.test.ts.
// Die Schritt-Wechsel nach Zeit bleiben im Zeitplan (`cueSchedule`); hier kommt dazu, was vom Ort abhängt.
// Nicht nerven: Mindestabstand zu jedem anderen Satz, je Anlass genau einmal, bergab nie antreiben, „Gemütlich“ nie antreiben,
// nie Prozent Kraft ohne Messung (Watt → Puls → Gefühl).
// Eigenständig (nur `spoken`): diese Datei wird mit der Hülle ins öffentliche Bau-Repo gespiegelt (ios-shell/scripts/sync-public.sh) –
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

export type CoachClimb = { /** Beginn/Ende auf der Tour (m) */ start: number; end: number; length: number; gain: number; /** Schnitt in % */ grade: number; /** so lange braucht der Nutzer sonst (min), nur mit genug eigenen Touren */ usualMin?: number };

export type CoachPlan = {
  bike: boolean;
  steps: GuideStep[];
  /** Tour in der Navigation: Länge (m, 0 = ohne Tour) und ihre Anstiege */
  length: number;
  climbs: CoachClimb[];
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
  /** Essen unterwegs: Minuten der Einheit, verteilt auf das, was man dabeihat (lib/fuelRules `eatTimes`) – fehlt/leer = keine Ansage */
  eats?: number[];
};

export type CoachState = { said: string[]; /** letzter Satz (ms der Einheit) – auch Schritt-Wechsel und Abbiegen zählen (`coachSpoke`) */ lastAt: number };
export const newCoach = (): CoachState => ({ said: [], lastAt: -Infinity });
/** ein anderer Satz wurde gesprochen (Schritt-Wechsel, Abbiegen) – hält den Mindestabstand */
export const coachSpoke = (s: CoachState, elapsed: number): CoachState => ({ ...s, lastAt: Math.max(s.lastAt, elapsed) });

export type CoachNow = { /** aktive Zeit der Einheit (ms) */ elapsed: number; /** Stelle auf der Tour (m), null = keine/abseits */ along: number | null; /** geglättetes Tempo (km/h) */ kmh: number | null; /** Steigung der letzten ~200 m in % */ grade: number | null };
export type CoachSay = { key: string; say: Spoken; state: CoachState };

/** Mindestabstand zwischen zwei Sätzen (ms) */
export const COACH_GAP = 45000;
/** Vorlauf vor einem Anstieg: etwa 30 s nach dem eigenen Tempo (Rad schnell ~300 m, zu Fuß 50–100 m) */
export function leadM(bike: boolean, kmh: number | null): number {
  const v = kmh && kmh > 1 ? kmh / 3.6 : bike ? 7 : 1.2;
  const m = v * 30;
  return bike ? Math.min(400, Math.max(150, m)) : Math.min(100, Math.max(50, m));
}
/** die eigene Zeit lohnt erst bei längeren Anstiegen (min) */
const USUAL_FROM = 3;
/** außer Anstieg und Abfahrt höchstens ein Satz je 5 Minuten im Schnitt */
const CALM_EVERY = 300000;
const CLIMB_KEY = /^(pre|half|top|down|on)-/;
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

const FEEL: Record<Zone, Spoken> = {
  1: { de: 'ganz locker', en: 'very easy' },
  2: { de: 'so, dass du noch reden kannst', en: 'easy enough to keep talking' },
  3: { de: '7 von 10, kurze Sätze gehen noch', en: '7 out of 10, short sentences still work' },
  4: { de: '8 von 10, nur noch einzelne Worte', en: '8 out of 10, single words only' },
  5: { de: 'fast alles, was geht', en: 'almost all out' },
};
const PACE: Record<Zone, Spoken> = { 1: { de: 'ganz locker', en: 'very easy' }, 2: { de: 'locker', en: 'easy' }, 3: { de: 'zügig', en: 'brisk' }, 4: { de: 'hart', en: 'hard' }, 5: { de: 'sehr hart', en: 'very hard' } };
export const paceWord = (z: Zone): Spoken => PACE[z];

/** Kraft in Worten: mit Wattmesser Watt, mit Pulsgurt Puls, sonst Gefühl – nie Prozent */
export function effortSay(zone: Zone, p: Pick<CoachPlan, 'by' | 'hr' | 'pw'>): Spoken {
  const pw = p.by === 'pw' ? p.pw?.[zone - 1] : undefined;
  if (pw) {
    const w = Math.round((pw.from + pw.to) / 10) * 5;
    return { de: `Um ${w} Watt.`, en: `Around ${w} watts.` };
  }
  const hr = p.by !== 'feel' ? p.hr?.[zone - 1] : undefined;
  if (hr) return { de: `Puls ${Math.round(hr.from)} bis ${Math.round(hr.to)}.`, en: `Heart rate ${Math.round(hr.from)} to ${Math.round(hr.to)}.` };
  const f = FEEL[zone];
  return { de: `${f.de[0].toUpperCase()}${f.de.slice(1)}.`, en: `${f.en[0].toUpperCase()}${f.en.slice(1)}.` };
}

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

/** Wie passt der Anstieg zum Schritt, der dort läuft? */
function climbFit(p: CoachPlan, step: GuideStep | undefined): Spoken {
  if (step && hard(step) && !p.calm) return step.kind === 'work' ? { de: 'Den nutzt du für deinen Block – gleichmäßig hoch, nicht überziehen.', en: 'Use it for your effort – steady up, do not overdo it.' } : { de: 'Gleichmäßig hoch, nicht überziehen.', en: 'Steady up, do not overdo it.' };
  if (step && (step.kind === 'rest' || step.kind === 'cool' || step.kind === 'warm' || step.zone === 1)) return p.bike ? { de: 'Ganz locker hoch, kleiner Gang.', en: 'Very easy up, small gear.' } : { de: 'Ganz ruhig hoch, kleine Schritte.', en: 'Very easy up, short steps.' };
  return p.bike ? { de: 'Bleib locker, leichter Gang.', en: 'Stay easy, light gear.' } : { de: 'Kleine Schritte, gleichmäßig.', en: 'Short steps, steady.' };
}

function climbAhead(p: CoachPlan, c: CoachClimb, toStart: number, step: GuideStep | undefined): Spoken {
  const lead = dist(toStart, true);
  const head: Spoken = p.bike
    ? { de: `In ${lead.de} Anstieg, ${dist(c.length).de} mit ${de(Math.round(c.grade))} Prozent.`, en: `Climb in ${lead.en}, ${dist(c.length).en} at ${Math.round(c.grade)} percent.` }
    : { de: `In ${lead.de} geht es bergauf, ${Math.round(c.gain / 10) * 10} Höhenmeter auf ${dist(c.length, true).de}.`, en: `Uphill in ${lead.en}, ${Math.round(c.gain / 10) * 10} meters of climbing over ${dist(c.length).en}.` };
  // höchstens zwei kurze Sätze: die eigene Zeit steht STATT des Tipps, nur bei längeren Anstiegen – im harten Block bleibt der Tipp (er sagt, was zu tun ist)
  const usual = c.usualMin && c.usualMin >= USUAL_FROM && !(step && hard(step) && !p.calm) ? { de: `Dafür brauchst du sonst ${about(c.usualMin).de}.`, en: `That usually takes you ${about(c.usualMin).en}.` } : null;
  return join(head, usual ?? climbFit(p, step));
}

/** Lohnt sich „Hälfte des Anstiegs“? */
const longClimb = (p: CoachPlan, c: CoachClimb) => (p.bike ? c.length >= 800 : c.gain >= 150);

/**
 * Nächster Satz für diesen Moment – höchstens einer, null = schweigen.
 * Reihenfolge = Vorrang: Anstieg voraus, Abfahrt im harten Schritt, oben, halb oben, Strecke, eigenes Tempo, zu schnell.
 */
export function coachNext(p: CoachPlan, s: CoachState, n: CoachNow): CoachSay | null {
  const st = guideAt(p.steps, n.elapsed);
  if (!st || st.done) return null;
  const had = (k: string) => s.said.includes(k);
  const out = (key: string, say: Spoken): CoachSay => ({ key, say, state: { said: [...s.said, key], lastAt: n.elapsed } });
  /** Anlass vorbei, ohne dass er gesagt wurde: merken, damit er nicht verspätet kommt */
  const quiet = n.elapsed - s.lastAt < COACH_GAP;
  const speed = n.kmh && n.kmh > 1 ? n.kmh / 3.6 : null;
  const along = n.along;

  if (along != null && p.length > 0) {
    const lead = leadM(p.bike, n.kmh);
    for (let i = 0; i < p.climbs.length; i++) {
      const c = p.climbs[i];
      const toStart = c.start - along;
      // voraus: einmal, zwischen `lead` und dem Beginn; dringend (< 80 m) auch ohne Mindestabstand
      if (!had(`pre-${i}`) && toStart > 0 && toStart <= lead && (!quiet || toStart < lead / 3)) {
        const eta = speed ? (toStart / speed) * 1000 : 0;
        return out(`pre-${i}`, climbAhead(p, c, toStart, guideAt(p.steps, n.elapsed + eta)?.step));
      }
      if (p.brief) continue;
      const inside = along >= c.start && along < c.end;
      if (inside && longClimb(p, c) && !had(`half-${i}`) && along >= c.start + c.length / 2 && along < c.start + c.length * 0.7 && !quiet)
        return out(`half-${i}`, p.calm || !p.bike ? { de: 'Hälfte des Anstiegs.', en: 'Halfway up.' } : { de: 'Hälfte des Anstiegs. Ruhig weiteratmen.', en: 'Halfway up. Keep breathing steadily.' });
      if (!had(`top-${i}`) && (had(`pre-${i}`) || had(`half-${i}`)) && along >= c.end && along < c.end + 200 && !quiet)
        return out(`top-${i}`, p.bike ? { de: 'Oben. Gut dosiert, jetzt rollen lassen.', en: 'Top. Well paced, let it roll now.' } : { de: 'Oben. Jetzt wieder locker.', en: 'Top. Easy again now.' });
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

  if (along != null && p.length > 0) {
    const left = p.length - along;
    const ahead = p.climbs.filter((c) => c.start > along).length;
    if (!had('route-half') && along >= p.length / 2 && along < p.length * 0.6) {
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
  const inClimb = n.along != null && p.climbs.some((c) => n.along! >= c.start && n.along! < c.end);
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
  let said = s.said;
  for (let i = 0; i < 12; i++) {
    const r = coachNext(p, { said, lastAt: -Infinity }, n);
    if (!r) break;
    said = r.state.said;
  }
  return { said, lastAt: s.lastAt };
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
