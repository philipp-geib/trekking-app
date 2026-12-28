// Unterwegs warnen, wenn das Tageslicht nicht reicht (Nutzer 27.12.: „unterwegs eine Warnung, wenn die Pausenzeit zu kurz wird für die Ankunft“). Rein, mit Test;
// gerechnet und angesagt in lib/darkLive, gezeigt in components/nav/DarkCard; gesperrt rechnet die Hülle damit (ios-shell/src/dark.ts). Einmal bei weniger als dem Vorlauf (30 min), noch einmal, wenn die Ankunft ins Dunkle rutscht.
import { distance, pointAlong, type LatLng } from './geo';
import { climb } from './hiking';

/** 1 = wird knapp, 2 = Ankunft im Dunkeln */
export type DarkLevel = 1 | 2;
export type DarkRun = {
  /** Stufe schon beim Losgehen */
  first?: 0 | DarkLevel;
  /** anstehende Stufe und seit wann (ms) sie gilt */
  wait?: DarkLevel;
  since?: number;
  /** schon gewarnt */
  told?: DarkLevel;
  /** Karte ist offen */
  open?: DarkLevel;
  /** Umkehren lohnt sich */
  turn?: boolean;
};

const MIN = 60000;
/** vorher zu wenig Daten: so lange unterwegs und so weit gegangen */
export const READY_MS = 15 * MIN, READY_M = 500;
/** war es schon beim Losgehen so knapp, erst nach dieser Zeit */
export const KNOWN_MS = 45 * MIN;
/** muss so lange am Stück gelten */
export const HOLD = MIN;
/** nach der ersten Warnung erst rot, wenn es wirklich im Dunkeln ist; Karte geht erst zu, wenn es deutlich reicht */
const DEEPER = 5 * MIN, CLEAR = 15 * MIN;

type In = { now: number; startedAt: number; walked: number; /** Ankunft (ms) */ arrival: number; /** dunkel ab (ms) */ dark: number; /** Vorlauf (ms) */ lead: number };

export function darkStep(run: DarkRun | undefined, x: In): { run: DarkRun; fire?: DarkLevel } {
  const r: DarkRun = { ...run }, buffer = x.dark - x.arrival;
  // schon dunkel (auch: im Dunkeln losgegangen) → nichts Neues mehr
  if (x.now >= x.dark) return { run: { ...r, wait: undefined, since: undefined } };
  const level: 0 | DarkLevel = buffer < 0 ? 2 : buffer < x.lead ? 1 : 0;
  r.first ??= level;
  if (r.open && buffer > x.lead + CLEAR) r.open = undefined;
  const age = x.now - x.startedAt;
  const news = level > (r.told ?? 0) && !(r.told && buffer > -DEEPER);
  if (!news || age < READY_MS || x.walked < READY_M || (level <= r.first && age < KNOWN_MS)) return { run: { ...r, wait: undefined, since: undefined } };
  // schwankt sie, gilt die mildere
  const hold = Math.min(r.wait ?? level, level) as DarkLevel, since = r.since ?? x.now;
  if (x.now - since < HOLD) return { run: { ...r, wait: hold, since } };
  return { run: { ...r, wait: undefined, since: undefined, told: hold, open: hold }, fire: hold };
}

/** Gehzeit bis zum Ziel (ms) je Stelle der Tour (m), aufsteigend */
export type RestTable = [number, number][];
export function restAt(t: RestTable, along: number): number | null {
  if (!t.length) return null;
  const i = t.findIndex(([m]) => m >= along);
  if (i < 0) return t[t.length - 1][1];
  if (!i) return t[0][1];
  const [a, x] = t[i - 1], [b, y] = t[i];
  return b > a ? x + ((y - x) * (along - a)) / (b - a) : y;
}

/** Was die Hülle gesperrt weitergerechnet hat: neuer als der Stand der Seite nur, wenn sie öfter gewarnt hat; sonst zählt nur, seit wann es knapp ist */
export const darkMerge = (page: DarkRun | undefined, shell: DarkRun): DarkRun =>
  (shell.told ?? 0) > (page?.told ?? 0) ? { ...shell } : { ...page, first: page?.first ?? shell.first, wait: shell.wait, since: shell.since };

/** Umkehren nur anbieten, wenn der Rückweg spürbar kürzer ist als der Rest (Zeiten in ms) */
export const turnPays = (back: number, rest: number) => back <= rest * 0.75 && rest - back >= 20 * MIN;

export type BackLine = { coords: [number, number, number | null][]; length: number; up: number; down: number };
const STEP = 12, SAME = 9, SAME_ELE = 6, LOOP = 60, GAP = 300;

/** Der gelaufene Weg zurück bis zum Start: ausgedünnt, Umwege und schon Zurückgegangenes fallen weg. null = Lücke darin (gefahren, GPS weg) oder zu kurz. */
export function walkedBack(track: (LatLng & { ele?: number })[]): BackLine | null {
  const line: { lat: number; lng: number; ele?: number; at: number }[] = [];
  for (let i = 0; i < track.length; i++) {
    const p = track[i], last = line[line.length - 1], d = last ? distance(last, p) : 0;
    if (i && distance(track[i - 1], p) > GAP) return null;
    if (last && d < STEP && i < track.length - 1) continue;
    const at = (last?.at ?? 0) + d;
    // wieder an einer früheren Stelle (hin und zurück gegangen) → das Stück dazwischen weg; Höhe muss passen, sonst schnitte es Serpentinen ab
    const j = line.findIndex((q) => at - q.at > LOOP && Math.abs(q.lat - p.lat) < 1e-4 && distance(q, p) <= SAME && (q.ele == null || p.ele == null || Math.abs(q.ele - p.ele) <= SAME_ELE));
    if (j >= 0) line.length = j + 1;
    else line.push({ lat: p.lat, lng: p.lng, ele: p.ele, at });
  }
  const length = line[line.length - 1]?.at ?? 0;
  if (line.length < 2 || length < READY_M / 2) return null;
  // Höhen glätten: das Zittern des GPS zählte sonst als Anstieg
  const ele = line.map((_, i) => {
    const near = line.slice(Math.max(0, i - 3), i + 4).flatMap((q) => (q.ele == null ? [] : [q.ele]));
    return near.length ? near.reduce((a, b) => a + b, 0) / near.length : null;
  });
  const coords = line.map((p, i): [number, number, number | null] => [p.lng, p.lat, ele[i]]).reverse();
  const { up, down } = climb(coords.map((c) => c[2] ?? undefined));
  return { coords, length, up, down };
}

/** Hin und zurück auf demselben Weg: Stelle der Umkehr (m), sonst null */
export function turnPoint(r: { points: LatLng[]; cumulative: number[]; length: number }): number | null {
  const L = r.length;
  if (r.points.length < 4 || L < 1000 || distance(r.points[0], r.points[r.points.length - 1]) > 200) return null;
  let same = 0;
  for (let i = 1; i <= 15; i++) {
    const s = (L / 2) * (i / 16);
    if (distance(pointAlong(r.points, r.cumulative, s), pointAlong(r.points, r.cumulative, L - s)) <= 40) same++;
  }
  return same >= 12 ? L / 2 : null;
}

export type DarkText = { title: string; sub: string; say: { de: string; en: string } };
/** Überschrift der Karte und Ansage; `home` = die Tour endet am Start */
export function darkText(level: DarkLevel, turn: boolean, home: boolean): DarkText {
  if (turn)
    return level === 2
      ? { title: 'Zeit zum Umkehren', sub: home ? 'Sonst bist du erst im Dunkeln zurück' : 'Sonst bist du erst im Dunkeln am Ziel', say: { de: 'Zeit zum Umkehren. Sonst wird es unterwegs dunkel.', en: 'Time to turn back. Otherwise it will get dark on the way.' } }
      : { title: 'Zeit zum Umkehren', sub: 'Sonst reicht das Tageslicht nur knapp', say: { de: 'Zeit zum Umkehren. Das Tageslicht reicht nur knapp.', en: 'Time to turn back. There is barely enough daylight left.' } };
  return level === 2
    ? { title: 'Stirnlampe bereithalten', sub: home ? 'Du bist erst im Dunkeln zurück' : 'Du bist erst im Dunkeln am Ziel', say: { de: 'Stirnlampe bereithalten. Du kommst erst im Dunkeln an.', en: 'Keep your headlamp ready. You will arrive after dark.' } }
    : { title: 'Keine lange Pause mehr', sub: 'Das Tageslicht reicht nur knapp', say: { de: 'Keine lange Pause mehr. Das Tageslicht reicht nur knapp.', en: 'No more long breaks. There is barely enough daylight left.' } };
}
