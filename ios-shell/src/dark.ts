// Warnung vor Dunkelheit bei gesperrtem Bildschirm (Bau 28/24, Fähigkeit `dark`): dieselben Regeln wie die Web-App (app/src/lib/darkWarn.ts). Die Seite
// schickt mit {type:'dark'} Sonnenuntergang, Vorlauf, Texte und die Gehzeit bis zum Ziel je Stelle der Tour (auch für die anderen Wege der Etappe);
// hier zählt die Stelle aus src/guide.ts. Gesperrt nur Ansage + Mitteilung – umkehren kann man erst in der App. Den Stand bekommt die Seite beim
// Entsperren zurück (`onDark`), damit sie nichts doppelt sagt und gleich die Karte zeigt. Ohne Telegramm (alte Seite, Schalter aus, „Heute nicht mehr warnen“): still.
import { darkStep, restAt, turnPays, walkedBack, type DarkRun, type RestTable } from '../../app/src/lib/darkWarn';
import { distance } from '../../app/src/lib/geo';
import { moveTime, type Sport } from '../../app/src/lib/sport';
import { guideNow, sayInBackground } from './guide';

type Text = { title: string; sub: string; say: string };
type Spot = { lat: number; lng: number; time: number; ele?: number };
export type DarkMsg = {
  on: boolean;
  /** Tour (Aufzeichnung) */
  id: string;
  startedAt: number;
  /** Kennung und Länge der geführten Tour */
  route: string;
  len: number;
  /** dunkel ab, Vorlauf (ms) */
  dark: number;
  lead: number;
  /** Gehzeit bis zum Ziel je Stelle; `ways` = andere Wege der Etappe */
  rest: RestTable;
  ways?: Record<string, RestTable>;
  sport: Sport;
  pace: number;
  say: boolean;
  en: boolean;
  /** Stufe 1/2, mit „t“ = Umkehren lohnt */
  texts: Record<'1' | '1t' | '2' | '2t', Text>;
  run: DarkRun;
  /** gelaufener Weg bis `t` (nach einem Neustart der Seite) */
  track?: { t: number; pts: [number, number, number | null][] };
};

const EVERY = 10000;
/** Abstand der gemerkten Stellen (m), wie `walkedBack` ausdünnt */
const STEP = 12;
let msg: DarkMsg | null = null;
let run: DarkRun = {};
let track: Spot[] = [];
let walked = 0;
let paused = false;
let last = 0;
let timer: ReturnType<typeof setInterval> | undefined;
let report: ((id: string, run: DarkRun) => void) | null = null;

/** Was nur die App kann (src/location.ts): offen oder nicht, Mitteilung zeigen */
type Host = { away: () => boolean; note: (title: string, body: string) => void };
let host: Host | null = null;
export const darkHost = (h: Host) => void (host = h);
/** App.tsx gibt den Stand an die Seite weiter */
export const onDark = (fn: typeof report) => void (report = fn);
/** beim Entsperren bzw. wenn die Seite (neu) da ist */
export const darkReport = () => msg && report?.(msg.id, run);

export function setDark(m: DarkMsg) {
  if (!m?.on || !Array.isArray(m.rest) || !Number.isFinite(m.dark)) {
    msg = null;
    clearInterval(timer);
    timer = undefined;
    return;
  }
  const fresh = msg?.id !== m.id;
  // hier schon gewarnt, die Seite weiß es noch nicht → Stand behalten
  if (fresh || (m.run?.told ?? 0) >= (run.told ?? 0)) run = { ...m.run };
  track = track.filter((p) => p.time > (m.track?.t ?? m.startedAt));
  if (m.track) track = [...m.track.pts.map(([lat, lng, ele]) => ({ lat, lng, time: m.track!.t, ...(ele != null ? { ele } : {}) })), ...track];
  msg = m;
  // lange Rast: es kommen keine Standorte, die Ankunft rückt trotzdem nach hinten
  timer ??= setInterval(() => host?.away() && darkBackground(), 60000);
}

/** Tour zu Ende */
export function clearDark() {
  msg = null;
  run = {};
  track = [];
  walked = 0;
  clearInterval(timer);
  timer = undefined;
}
export const darkPaused = (p: boolean) => void (paused = p);

/** gezählter Punkt (src/km.ts, im Vordergrund der Stand der Seite); `sum` = Strecke bisher (m) */
export function darkPoint(p: { lat: number; lng: number; time: number }, ele: number | null | undefined, sum: number) {
  walked = sum;
  const a = track[track.length - 1];
  if (!sum || (a && (p.time <= a.time || distance(a, p) < STEP))) return;
  track.push({ lat: p.lat, lng: p.lng, time: p.time, ...(ele != null ? { ele } : {}) });
}

/** Im Hintergrund prüfen (je Standort und einmal je Minute) */
export function darkBackground(now = Date.now()) {
  const m = msg;
  if (!m || paused || (now - last < EVERY && now >= last)) return;
  const g = guideNow();
  if (!g || g.id !== m.route || Math.abs(g.len - m.len) >= 1 || g.along == null || g.done) return;
  const rest = restAt((g.way ? m.ways?.[g.way] : m.rest) ?? [], g.along);
  if (rest == null) return;
  last = now;
  const s = darkStep(run, { now, startedAt: m.startedAt, walked, arrival: now + rest, dark: m.dark, lead: m.lead });
  run = s.run;
  if (!s.fire) return;
  const b = walkedBack(track);
  run.turn = !!b && turnPays(moveTime(m.sport, b.length, b.up, b.down, m.pace), rest);
  const t = m.texts[`${s.fire}${run.turn ? 't' : ''}`];
  if (m.say) sayInBackground(t.say, m.en);
  host?.note(t.title, t.sub);
  darkReport();
}
