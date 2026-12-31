// Sprachansagen der Navigation in Deutsch und Englisch (Nutzer 23.11.): ganze Sätze je Sprache statt Wort-für-Wort-Übersetzung
// über en.json (die machte aus „Jetzt links abbiegen.“ „Now lTurn inks.“). Rein → testbar (spoken.test.ts).
import type { Guide, Side, TurnKind } from './turns';

export type Spoken = { de: string; en: string };

const round = (m: number) => (m >= 1000 ? Math.round(m / 100) * 100 : m >= 200 ? Math.round(m / 50) * 50 : Math.round(m / 10) * 10);

/** „300 Metern“ (nach „In“) bzw. „300 Meter“; englisch „300 metres“ */
export function spokenDist(m: number, en: boolean, dative = true): string {
  const r = round(Math.max(0, m));
  if (r >= 1000) {
    const k = r / 1000;
    if (en) return `${k} ${k === 1 ? 'kilometre' : 'kilometres'}`;
    return `${String(k).replace('.', ',')} ${dative && k !== 1 ? 'Kilometern' : 'Kilometer'}`;
  }
  return en ? `${r} metres` : `${r} ${dative ? 'Metern' : 'Meter'}`;
}

const SIDE_DE: Record<Side, string> = { left: 'links', right: 'rechts' };

/** Abbiege-Satzteil klein, z. B. „links abbiegen“ / „turn left“ */
export function turnPhrase(kind: TurnKind, side: Side | undefined, en: boolean): string {
  const s = side ? (en ? side : SIDE_DE[side]) : '';
  if (en) {
    switch (kind) {
      case 'slight': return `keep slightly ${s}`;
      case 'turn': return `turn ${s}`;
      case 'sharp': return `turn sharp ${s}`;
      case 'uturn': return 'make a U-turn';
      case 'curve': return `follow the sharp ${side === 'right' ? 'right' : 'left'} bend`;
      default: return 'continue straight ahead';
    }
  }
  switch (kind) {
    case 'slight': return `leicht ${s} halten`;
    case 'turn': return `${s} abbiegen`;
    case 'sharp': return `scharf ${s} abbiegen`;
    case 'uturn': return 'wenden';
    case 'curve': return side === 'right' ? 'scharfe Rechtskurve' : 'scharfe Linkskurve';
    default: return 'geradeaus';
  }
}

const both = (f: (en: boolean) => string): Spoken => ({ de: f(false), en: f(true) });

/** Abbiegen: `dist` null = jetzt; mit Straßenname „… auf Dalbergstraße“ (wie Google Maps) */
export const sayTurn = (g: Pick<Guide, 'kind' | 'side' | 'street'>, dist: number | null): Spoken =>
  both((en) => {
    const p = turnPhrase(g.kind, g.side, en) + (g.street ? (en ? ` onto ${g.street}` : ` auf ${g.street}`) : '');
    if (dist == null) return en ? `Now ${p}.` : `Jetzt ${p}.`;
    return en ? `In ${spokenDist(dist, en)}, ${p}.` : `In ${spokenDist(dist, en)} ${p}.`;
  });

export const sayFinish = (dist: number | null): Spoken =>
  dist == null
    ? { de: 'Du hast dein Ziel erreicht.', en: 'You have reached your destination.' }
    : both((en) => (en ? `In ${spokenDist(dist, en)}, you will reach your destination.` : `In ${spokenDist(dist, en)} erreichst du dein Ziel.`));

/** Falsche Richtung auf der Tour (lib/wrongWay) */
export const sayWrongWay = (): Spoken => ({ de: 'Falsche Richtung. Bitte umdrehen.', en: 'Wrong direction. Please turn around.' });

/** Anhänger: steile Stelle gleich voraus */
export const saySteep = (dist: number, grade: number, down: boolean): Spoken => ({
  de: `Achtung, in ${Math.max(10, Math.round(dist / 10) * 10)} Metern ${Math.round(grade)} Prozent ${down ? 'bergab. Langsam fahren oder absteigen.' : 'bergauf.'}`,
  en: `Careful, in ${Math.max(10, Math.round(dist / 10) * 10)} meters ${Math.round(grade)} percent ${down ? 'downhill. Ride slowly or get off.' : 'uphill.'}`,
});

/** Anstieg voraus: Nummer i von n, Länge m, Höhenmeter, Ø % */
export const sayClimbSoon = (dist: number, i: number, n: number, length: number, gain: number, grade: number): Spoken =>
  both((en) =>
    en
      ? `In ${spokenDist(dist, en)}, climb ${i} of ${n} begins: ${spokenDist(length, en)}, ${Math.round(gain)} metres of climbing, averaging ${Math.round(grade)} percent.`
      : `In ${spokenDist(dist, en)} beginnt Anstieg ${i} von ${n}: ${spokenDist(length, en, false)}, ${Math.round(gain)} Höhenmeter, im Schnitt ${Math.round(grade)} Prozent.`,
  );

export const sayClimbStart = (i: number, n: number, gain: number): Spoken => ({
  de: `Anstieg ${i} von ${n} beginnt. ${Math.round(gain)} Höhenmeter.`,
  en: `Climb ${i} of ${n} begins. ${Math.round(gain)} metres of climbing.`,
});

export const sayClimbTop = (rest: number): Spoken =>
  both((en) => (en ? `${spokenDist(rest, en)} to the top of the climb.` : `Noch ${spokenDist(rest, en, false)} bis zum Ende des Anstiegs.`));

/** Abgekürzt (Nutzer 9./18.12.): ein Satz, wie viel der Tour ausgelassen wurde */
export const sayShortcut = (skipped: number): Spoken =>
  both((en) => (en ? `Shortcut. ${spokenDist(skipped, en)} of the tour skipped.` : `Abgekürzt. ${spokenDist(skipped, en, false)} der Tour ausgelassen.`));

/** Geplante Tour führt mehrmals durchs Ziel (Acht): beim Durchfahren */
export const sayMore = (left: number): Spoken =>
  both((en) => (en ? `${spokenDist(left, en)} to go.` : `Noch ${spokenDist(left, en, false)} bis zum Ziel.`));

/** Überschrift der Abseits-Warnungen (lib/navigation `Alert`) – App und Hülle sagen dasselbe */
export const OFF_TITLE = {
  edge: { de: 'Am Rand des Bereichs', en: 'At the edge of the zone' },
  off: { de: 'Tour verlassen', en: 'Leaving the tour' },
  far: { de: 'Weit abseits der Tour', en: 'Far off the tour' },
  reminder: { de: 'Immer noch abseits', en: 'Still off course' },
} satisfies Record<string, Spoken>;

/** Tour verlassen (Titel aus OFF_TITLE) */
export const sayOff = (title: Spoken, dist: number): Spoken =>
  both((en) => (en ? `${title.en}. ${spokenDist(dist, en)} off the tour.` : `${title.de}. ${spokenDist(dist, en, false)} neben der Tour.`));

/** Gerade verlassen (lib/turnBack): was zu tun ist – der Abstand steht im Hinweis */
export const sayTurnBack = (): Spoken => ({ de: `${OFF_TITLE.off.de}. Bitte umdrehen.`, en: 'You have left the tour. Please turn around.' });

/** Auf eine Variante gelaufen, die App hat umgestellt (lib/wayLive); `null` = Hauptweg */
export const sayWay = (title: string | null): Spoken =>
  title == null ? { de: 'Weiter auf dem Hauptweg.', en: 'Continuing on the main route.' } : { de: `Neuer Weg: ${title}.`, en: `New route: ${title.replace(/^Variante über /, 'Variant via ').replace(/^Variante\b/, 'Variant')}.` };

/** Abseits ohne Netz (Nutzer 14.12.): Abstand + warum nicht umgeplant wird */
export const sayNoWay = (dist: number): Spoken =>
  both((en) =>
    en
      ? `${spokenDist(dist, en)} off the tour. No connection to reroute. Check the map or turn back.`
      : `${spokenDist(dist, en, false)} neben der Tour. Kein Netz zum Umplanen. Schau auf die Karte oder dreh um.`,
  );

/** Weit weg gestartet, ohne Netz (Nutzer 18.12.): kein „neben der Tour“ – man ist auf dem Weg zum Start */
export const sayNoWayStart = (dist: number): Spoken =>
  both((en) =>
    en
      ? `Start of the tour ${spokenDist(dist, en)} away. No connection to plan the way. Check the map.`
      : `Start der Tour ${spokenDist(dist, en, false)} entfernt. Kein Netz zum Planen des Wegs. Schau auf die Karte.`,
  );

/** Pace gesprochen: „5 Minuten 12“ / „5 minutes 12“ */
function spokenPace(msPerKm: number, en: boolean): string {
  let m = Math.floor(msPerKm / 60000), sec = Math.round((msPerKm % 60000) / 1000);
  if (sec === 60) { m++; sec = 0; }
  const min = en ? (m === 1 ? 'minute' : 'minutes') : m === 1 ? 'Minute' : 'Minuten';
  return sec ? `${m} ${min} ${sec}` : `${m} ${min}`;
}

/** Kilometer-Ansage (Laufen/Gehen): „3 Kilometer. Letzter Kilometer 5 Minuten 12. Schnitt 5 Minuten 20.“ */
export const sayKm = (km: number, lastMs: number, avgMs: number): Spoken =>
  both((en) => {
    const head = en ? `${km} ${km === 1 ? 'kilometre' : 'kilometres'}.` : `${km} Kilometer.`;
    if (!(lastMs > 0) || lastMs >= 3600000) return head;
    const last = en ? ` Last kilometre ${spokenPace(lastMs, en)}.` : ` Letzter Kilometer ${spokenPace(lastMs, en)}.`;
    const avg = km > 1 && avgMs > 0 && avgMs < 3600000 ? (en ? ` Average ${spokenPace(avgMs, en)}.` : ` Schnitt ${spokenPace(avgMs, en)}.`) : '';
    return head + last + avg;
  });

const unit = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Rundenzeit gesprochen: „2 Minuten 41“, „48 Sekunden“, „1 Stunde 12 Minuten“ */
function spokenLap(sec: number, en: boolean): string {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const min = en ? unit(m, 'minute', 'minutes') : unit(m, 'Minute', 'Minuten');
  if (h) return `${en ? unit(h, 'hour', 'hours') : unit(h, 'Stunde', 'Stunden')}${m ? ` ${min}` : ''}`;
  if (!m) return en ? unit(s, 'second', 'seconds') : unit(s, 'Sekunde', 'Sekunden');
  return s ? `${min} ${s}` : min;
}

/** Runde fertig (Nutzer 25.12.): „Runde 3: 2 Minuten 41. 5 Sekunden schneller als die vorherige.“; `faster` in s (negativ = langsamer, null = erste) */
export const sayLap = (n: number, sec: number, faster: number | null, best: boolean): Spoken =>
  both((en) => {
    const head = en ? `Lap ${n}: ${spokenLap(sec, en)}.` : `Runde ${n}: ${spokenLap(sec, en)}.`;
    if (faster == null) return head;
    const top = best ? (en ? ' Fastest lap.' : ' Schnellste Runde.') : '';
    if (!faster) return `${head}${top}${en ? ' Same as the previous one.' : ' Gleich schnell wie die vorherige.'}`;
    const d = spokenLap(Math.abs(faster), en);
    const word = en ? (faster > 0 ? 'faster' : 'slower') : faster > 0 ? 'schneller' : 'langsamer';
    return `${head}${top} ${d} ${word} ${en ? 'than the previous one.' : 'als die vorherige.'}`;
  });

export const SAY = {
  back: { de: 'Zurück auf der Tour.', en: 'Back on the tour.' },
  rejoin: { de: 'Weg zurück zur Tour berechnet.', en: 'Found a way back to the tour.' },
  steepTour: { de: 'Achtung, gefährlich steile Stelle auf dem Weg. Mit Anhänger besser umplanen.', en: 'Careful, dangerously steep section on the way. With a trailer, better change the route.' },
  stairs: { de: 'Achtung, Treppe auf dem Weg.', en: 'Careful, stairs on the way.' },
  /** nach „Umdrehen“ weitergegangen (lib/turnBack) */
  recalc: { de: 'Tour neu berechnet.', en: 'Tour recalculated.' },
  rejoinGoal: { de: 'Neuer Weg zum Ziel berechnet.', en: 'Found a new way to the destination.' },
  rejoinStart: { de: 'Weg zum Start der Tour berechnet.', en: 'Found a way to the start of the tour.' },
  rejoinBlock: { de: 'Weg gesperrt. Neuer Weg drumherum berechnet.', en: 'Way blocked. Found a way around.' },
  voiceOn: { de: 'Sprachansagen an.', en: 'Voice guidance on.' },
  sample: { de: 'In 300 Metern rechts abbiegen.', en: 'In 300 metres, turn right.' },
} satisfies Record<string, Spoken>;
