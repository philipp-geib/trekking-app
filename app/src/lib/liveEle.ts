// Höhen während der Aufzeichnung auf Meereshöhe (Nutzer 27.12.: steiler Anstieg am Anfang, den es nicht gab). Das iPhone meldet zwei verschiedene
// Bezüge: im Vordergrund-Abo Höhe über dem Meer, in der Hintergrund-Aufzeichnung Höhe über dem Ellipsoid (expo-location, in Deutschland ~36–50 m höher; Android immer).
// Punkte bleiben wie gemessen; gemerkt wird nur, ab wann welcher Versatz gilt. Der Versatz ist der Median (Messung − Gelände) je Stück mit gleicher Quelle.
// Neues Stück = Sprung, den man nicht gegangen oder gefahren sein kann. Rein, mit Test; Geländehöhen holt lib/liveDem.
import { pressureHeight } from './baroClimb';
import { distance } from './geo';
import type { TrackPoint } from './types';

export type EleSample = { t: number; lat: number; lng: number; /** Messung − Gelände (m) */ r: number };
/** Stück mit gleicher Höhenquelle: gilt ab `t`; `b` = letzte Messung davor, `j` = Sprung dorthin (m) */
type Piece = { t: number; b?: number; j: number; s: EleSample[]; /** Höhen stimmen schon (fortgesetzte Tour) */ ok?: boolean };
type Last = { t: number; e: number; lat: number; lng: number; bar?: number };
/** Sprung nach einer Lücke: Aufzug oder andere Quelle? Entscheidet das Gelände später. `n` = schon gezählte Höhenmeter */
type Doubt = { t: number; b: number; d: number; lat: number; lng: number; n?: number };
export type EleLive = { p: Piece[]; last?: Last; c?: Doubt };
export type EleFix = { time: number; lat: number; lng: number; ele: number; bar?: number | null };

/** kleinere Sprünge sind Rauschen und zählen wie bisher */
export const JUMP = 15;
/** schneller (m/s) geht es ohne Strecke nicht hinauf (Aufzug 1–5) */
const LIFT = 6;
/** am Start gilt jeder Sprung über 40 % (wie startFix), nach einer Lücke ab 60 % der Zweifel, sonst über 100 % */
const EARLY = 0.4, DOUBT = 0.6, STEEP = 1;
const KEEP = 60, TRUST = 3, FAR = 100, FAR_N = 5;
/** weiter weg kann kein Bezug liegen (Geoid ±110 m) – Messung bzw. Kachel falsch */
const MAX_OFF = 150;

export const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Fortgesetzte Tour: was da ist, hat schon richtige Höhen. */
export const eleKnown = (last?: TrackPoint): EleLive => ({ p: [{ t: 0, j: 0, s: [], ok: true }], ...(last?.ele != null ? { last: { t: last.time, e: last.ele, lat: last.lat, lng: last.lng } } : {}) });

/** Nächste Messung. `shift` = Sprung der Quelle (m): Bezugshöhe der Höhenmeter mitziehen, nichts zählen. `early` = noch am Start. */
export function eleStep(s: EleLive | undefined, f: EleFix, early = false): { s: EleLive; shift: number } {
  const last: Last = { t: f.time, e: f.ele, lat: f.lat, lng: f.lng, ...(f.bar != null ? { bar: f.bar } : {}) };
  if (!s) return { s: { p: [{ t: 0, j: 0, s: [] }], last }, shift: 0 };
  const a = s.last, known = !!s.p[s.p.length - 1]?.ok;
  if (!a) return { s: known ? { p: [...s.p, { t: f.time, j: 0, s: [] }], last } : { ...s, last }, shift: 0 };
  if (f.time <= a.t) return { s, shift: 0 };
  const dt = (f.time - a.t) / 1000, moved = distance(a, f), d = f.ele - a.e;
  const cut = (j: number) => ({ s: { p: [...s.p, { t: f.time, b: a.t, j, s: [] }], last }, shift: j });
  // nach dem Fortsetzen immer ein neues Stück: davor steht das Höhenmodell, ab jetzt misst das Handy
  if (known) return cut(Math.abs(d) >= JUMP && Math.abs(d) > moved * EARLY ? d : 0);
  // Luftdruck auf beiden Seiten: er weiß, wie viel davon echt ist
  if (a.bar != null && f.bar != null) {
    const j = d - (pressureHeight(f.bar) - pressureHeight(a.bar));
    return Math.abs(j) >= JUMP ? cut(j) : { s: { ...s, last }, shift: 0 };
  }
  if (Math.abs(d) < JUMP) return { s: { ...s, last }, shift: 0 };
  if (early ? Math.abs(d) > moved * EARLY : Math.abs(d) > moved * STEEP && Math.abs(d) / dt > LIFT) return cut(d);
  if (Math.abs(d) <= moved * DOUBT) return { s: { ...s, last }, shift: 0 };
  // wieder hinunter: war echt (Aufzug, Turm)
  const back = s.c && Math.abs(s.c.d + d) < Math.abs(s.c.d) * 0.4;
  return { s: { ...s, last, c: back ? undefined : { t: f.time, b: a.t, d, lat: f.lat, lng: f.lng } }, shift: 0 };
}

/** Sprung einer schon laufenden Rechnung ohne Stand (Hülle bei gesperrtem Bildschirm) */
export const eleJump = (a: EleFix, f: EleFix) => eleStep({ p: [], last: { t: a.time, e: a.ele, lat: a.lat, lng: a.lng } }, f).shift;

const at = (p: Piece[], t: number) => {
  let i = p.length - 1;
  while (i > 0 && p[i].t > t) i--;
  return i;
};

/** Geländehöhe `h` zu einer Messung. `undo` = Höhenmeter, die nur der Wechsel der Quelle waren (vorher gezählt). */
export function eleSample(s: EleLive, f: EleFix, h: number): { s: EleLive; undo: number } {
  const r = f.ele - h;
  if (!Number.isFinite(r) || Math.abs(r) > MAX_OFF) return { s, undo: 0 };
  const i = at(s.p, f.time);
  const p = s.p.map((q, k) => (k === i ? { ...q, s: [...q.s, { t: f.time, lat: f.lat, lng: f.lng, r }].slice(-KEEP) } : q));
  const c = s.c, k = c ? at(p, c.t) : -1;
  if (!c || k !== i) return { s: { ...s, p }, undo: 0 };
  // Zweifel klären: ≥ 100 m weiter passt die Höhe wieder zum Gelände (Aufzug, Treppe) oder liegt dauerhaft daneben (andere Quelle)
  const far = p[k].s.filter((q) => q.t >= c.t && distance(q, c) >= FAR);
  if (far.length < FAR_N) return { s: { ...s, p }, undo: 0 };
  const old = p[k].s.filter((q) => q.t < c.t);
  const was = old.length ? median(old.map((q) => q.r)) : k ? offsets({ p: s.p.slice(0, k) })[k - 1] + p[k].j : 0;
  const d = median(far.map((q) => q.r)) - was;
  if (Math.abs(d) < JUMP || Math.abs(d - c.d) > Math.abs(c.d) * 0.4) return { s: { ...s, p, c: undefined }, undo: 0 };
  const next: Piece = { t: c.t, b: c.b, j: c.d, s: p[k].s.filter((q) => q.t >= c.t) };
  return { s: { ...s, c: undefined, p: [...p.slice(0, k), { ...p[k], s: old }, next, ...p.slice(k + 1)] }, undo: c.n ?? 0 };
}

/** Versatz je Stück (m, von der Messung abzuziehen). Zu wenige Werte: über den Sprung vom sicheren Nachbarn; ganz ohne Gelände gilt der Anfang. */
export function offsets(s: EleLive): number[] {
  const p = s.p;
  let sure = p.map((q): boolean => !!q.ok || q.s.length >= TRUST);
  if (!sure.some(Boolean)) {
    const most = p.reduce((m, q, i) => (q.s.length > p[m].s.length ? i : m), 0);
    sure = p.map((q, i) => i === most && q.s.length > 0);
  }
  const out = p.map((q, i): number | null => (sure[i] ? (q.ok ? 0 : median(q.s.map((x) => x.r))) : null));
  let first = out.findIndex((v) => v != null);
  if (first < 0) out[(first = 0)] = 0;
  for (let i = first - 1; i >= 0; i--) out[i] = out[i + 1]! - p[i + 1].j;
  for (let i = first + 1; i < p.length; i++) out[i] ??= out[i - 1]! + p[i].j;
  return out as number[];
}

/** Höhe über dem Meer zu einer Messung von jetzt */
export const seaLevel = (s: EleLive | undefined, ele: number) => (s?.p.length ? ele - offsets(s)[s.p.length - 1] : ele);

/** Bezugshöhe aus der Zeit `t` auf die Quelle von jetzt */
export const eleRebase = (s: EleLive | undefined, ele: number, t: number) => (s ? s.p.reduce((e, q) => (q.t > t ? e + q.j : e), ele) : ele);

/** begann nach `t` ein neues Stück? */
export const eleBroke = (s: EleLive | undefined, t: number) => !!s && s.p.length > 1 && s.p[s.p.length - 1].t > t;

const kept = new WeakMap<TrackPoint[], { key: string; out: TrackPoint[] }>();
/** Weg mit Höhen über dem Meer (Anzeige, Höhenmeter); gleiche Eingabe = gleiche Liste. Dazwischen gerechnete Punkte im Sprung ohne Höhe. */
export function seaPoints(points: TrackPoint[], s: EleLive | undefined): TrackPoint[] {
  if (!s?.p.length) return points;
  const off = offsets(s).map((v) => Math.round(v * 10) / 10);
  if (off.every((v) => !v)) return points;
  const key = off.map((v, i) => `${s.p[i].t}:${v}`).join();
  const old = kept.get(points);
  if (old?.key === key) return old.out;
  let i = 0;
  const out = points.map((q) => {
    while (i + 1 < s.p.length && q.time >= s.p[i + 1].t) i++;
    if (q.ele == null) return q;
    const n = s.p[i + 1];
    if (n?.b != null && q.time > n.b && q.time < n.t) return { ...q, ele: undefined };
    return off[i] ? { ...q, ele: Math.round((q.ele - off[i]) * 10) / 10 } : q;
  });
  kept.set(points, { key, out });
  return out;
}

/** Stand aus schon gespeicherten Punkten (Tour lief schon vor dem Update) */
export function eleFrom(points: TrackPoint[]): EleLive | undefined {
  let s: EleLive | undefined, far = 0;
  points.forEach((q, i) => {
    if (i && far < 200) far += distance(points[i - 1], q);
    if (q.ele != null) s = eleStep(s, { ...q, ele: q.ele }, far < 200).s;
  });
  return s && { ...s, c: undefined };
}
