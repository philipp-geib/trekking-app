// Runden in EINER Aufzeichnung (Nutzer 25.12.: Rundstrecken-Rennen, Training auf einer Runde). Kein Schalter: wer auf einer Rundtour nach dem
// Ziel weiterfährt, zählt weiter. Rein (ohne React/Netz) – App (lib/tracking) und Hülle bei gesperrtem Bildschirm (ios-shell src/laps.ts) rechnen gleich.
// (lib/laps.ts vergleicht dagegen mehrere gemachte Touren derselben geplanten Tour.)
//
// Eine Runde zählt, wenn man vorwärts über den Start kommt und seit dem letzten Mal ≥ 80 % der Tour abgefahren hat. Die Zeit am Start wird zwischen
// zwei Messungen berechnet. `u` = Stelle zum Start (m): vor dem Start negativ, dahinter positiv.
import { distance, type LatLng } from './geo';
import { sayLap, type Spoken } from './spoken';
import type { Sport } from './sport';

/** fertige Runde: Beginn, Ende (ms), Zeit ohne Pausen von Hand (ms), Länge der Tour (m) */
export type LapRec = { a: number; b: number; ms: number; m: number; /** abgekürzt: zählt, wird aber nicht verglichen */ cut?: true };

/** laufende Runde (Aufzeichnung) */
export type LapRun = {
  /** Tour + Länge: neu berechneter Weg = neu zählen */
  key: string;
  /** Beginn der laufenden Runde (ms), fehlt = noch keine */
  from?: number;
  /** Pause von Hand in dieser Runde (ms) */
  held: number;
  /** abgefahrene Abschnitte */
  bins: number[];
  /** letzte Messung auf der Tour */
  along?: number;
  u?: number;
  t?: number;
  pos?: LatLng;
  /** vor bzw. hinter dem Start (mit Spielraum gegen GPS-Zittern) */
  side?: 'in' | 'out';
  /** Losfahren: solange man an dieser Stelle steht, läuft die Zeit noch nicht */
  wait?: { lat: number; lng: number; t: number };
  /** über den Start: Navigation beginnt die Tour von vorn, sobald man klar weiterfährt */
  again?: boolean;
  /** in dieser Runde wieder im Ziel gewesen (lib/arriveGate) – auch abgekürzt zu Ende */
  home?: boolean;
};

export type LapLine = { id: string; points: LatLng[]; cumulative: number[]; length: number };
export type LapFix = LatLng & { time: number; accuracy?: number | null };

export const LAP = {
  /** Start und Ziel höchstens so weit auseinander (m) */
  gap: 100,
  /** kürzeste Runde (m) */
  min: 300,
  /** so viel der Tour muss abgefahren sein */
  cover: 0.8,
  /** so nah an der Tour (m) */
  off: 50,
  /** zurück hinter den Start zählt erst ab hier (m) – GPS-Zittern */
  back: 15,
  /** ab hier hinter dem Start fährt man wirklich weiter (m) */
  on: 25,
};

/** Tour, auf der man Runden fahren kann */
export const isLapLine = (r: { points: LatLng[]; length: number } | null | undefined): boolean =>
  !!r && r.points.length > 2 && r.length >= LAP.min && distance(r.points[0], r.points[r.points.length - 1]) <= LAP.gap;

/** Kurze Runde (Rad ≤ 5 km, Laufen ≤ 3 km): gleich ab dem Start Rundenzeit zeigen und ansagen statt „Ziel erreicht“. Sonst erst ab der zweiten Runde. */
export function isShortLap(r: { points: LatLng[]; length: number } | null | undefined, sport: Sport | undefined): boolean {
  if (!isLapLine(r)) return false;
  const max = sport === 'rad' || sport === 'mtb' || sport === 'rennrad' ? 5000 : sport === 'laufen' ? 3000 : 0;
  return r!.length <= max;
}

const binCount = (len: number) => Math.min(40, Math.max(10, Math.floor(len / 25)));

/** Stück um den Start: Ende der Tour (u < 0) und Anfang (u ≥ 0) */
type Gate = { pts: LatLng[]; u: number[]; w: number };
const gates = new WeakMap<LatLng[], Gate>();
function gateOf(l: LapLine): Gate {
  const hit = gates.get(l.points);
  if (hit) return hit;
  const w = Math.min(150, l.length / 4);
  const n = l.points.length;
  const gap = distance(l.points[n - 1], l.points[0]);
  const pts: LatLng[] = [], u: number[] = [];
  let i = n - 1;
  while (i > 0 && l.length - l.cumulative[i] < w) i--;
  for (; i < n; i++) (pts.push(l.points[i]), u.push(l.cumulative[i] - l.length - gap));
  for (let k = 0; k < n; k++) {
    if (k || gap > 0.5) (pts.push(l.points[k]), u.push(l.cumulative[k]));
    if (l.cumulative[k] >= w) break;
  }
  const g = { pts, u, w };
  gates.set(l.points, g);
  return g;
}

/** Stelle zum Start aus der Nähe: nächstes Stück, bei doppeltem Weg (Stichstraße zum Start) das in Fahrtrichtung, unklar (steht): das passend zur letzten Stelle `u0`. null = nicht dort */
function nearStart(g: Gate, p: LatLng, prev: LatLng | undefined, u0: number | undefined): number | null {
  const ky = 111195, kx = ky * Math.cos((p.lat * Math.PI) / 180);
  const mx = prev ? (p.lng - prev.lng) * kx : 0, my = prev ? (p.lat - prev.lat) * ky : 0;
  const moving = Math.hypot(mx, my) >= 3;
  let best = Infinity, at: number | null = null;
  for (let i = 0; i < g.pts.length - 1; i++) {
    const ax = (g.pts[i].lng - p.lng) * kx, ay = (g.pts[i].lat - p.lat) * ky;
    const dx = (g.pts[i + 1].lng - p.lng) * kx - ax, dy = (g.pts[i + 1].lat - p.lat) * ky - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d > LAP.off) continue;
    const u = g.u[i] + t * (g.u[i + 1] - g.u[i]);
    const score = d + (moving && mx * dx + my * dy < 0 ? 15 : 0) + (u0 == null ? 0 : Math.min(10, Math.abs(u - u0) / 8));
    if (score < best) {
      best = score;
      at = u;
    }
  }
  return at;
}

const fresh = (key: string): LapRun => ({ key, held: 0, bins: [] });

export type LapStep = {
  run: LapRun;
  /** gerade fertig */
  lap?: LapRec;
  /** Navigation ab hier von vorn (m ab Start) */
  restart?: number;
};

/** `home`: beim letzten geplanten Durchgang im Ziel (arriveGate `lastPass`) – dann zählt die Runde auch abgekürzt (Nutzer 25.12.: „dann egal, keine Prozent-Regel“). Nächste Messung; `along`/`off` = Stelle auf der Tour und Abstand dazu (lib/navigation bzw. Hülle guide.ts). */
export function lapStep(prev: LapRun | undefined, fix: LapFix, l: LapLine, along: number | undefined, off: number | undefined, home = false): LapStep {
  const key = `${l.id}:${Math.round(l.length)}`;
  const r: LapRun = prev?.key === key ? { ...prev } : fresh(key);
  if ((fix.accuracy ?? 0) > LAP.off || (r.t != null && fix.time <= r.t)) return { run: r };
  const L = l.length;
  const g = gateOf(l);
  const back = home && r.from != null && fix.time - r.from > 30000 && !r.again;
  if (back) r.home = true;
  if (!back && (along == null || !((off ?? Infinity) <= LAP.off))) {
    // neben der Tour: Anschluss verloren, die Runde läuft weiter
    r.along = r.u = undefined;
    return { run: r };
  }
  // Tour, die unterwegs am Start vorbeikommt (Acht): der Start zählt nur an ihrem Anfang bzw. Ende
  const close = back || along! <= g.w + 30 || along! >= L - g.w - 30 ? nearStart(g, fix, r.pos, r.u) : null;
  if (close == null && (along == null || !((off ?? Infinity) <= LAP.off))) return { run: r };
  const u = close ?? (along! <= L / 2 ? along! : along! - L);
  // abgekürzt zurück ins Ziel: die Stelle sprang dorthin, die Runde endet am Strich
  if (back && r.side === 'out') r.side = 'in';
  const u0 = back && r.u != null && Math.abs(r.u) > g.w + 30 ? undefined : r.u, t0 = r.t;
  const t = fix.time;

  // Losfahren: Zeit beginnt erst, wenn man die Stelle verlässt
  if (r.wait) {
    const d = distance(r.wait, fix);
    if (d > 10) r.wait = undefined;
    else if (t > r.wait.t && (d / (t - r.wait.t)) * 1000 < 0.5) r.from = t;
  }

  let lap: LapRec | undefined;
  const start = (at: number, wait: boolean) => {
    r.from = at;
    r.held = 0;
    r.bins = [];
    r.along = undefined;
    r.home = undefined;
    r.wait = wait ? { lat: fix.lat, lng: fix.lng, t } : undefined;
  };
  if (r.side == null) {
    if (u < 0) r.side = 'in';
    else {
      r.side = 'out';
      // Startpunkt nicht genau getroffen: ein Stück dahinter losgefahren
      if (u <= LAP.gap) start(t, true);
    }
  } else if (r.side === 'in') {
    if (u >= 0 && u < L / 4) {
      const cross = u0 != null && t0 != null && u0 < 0 && u0 > -L / 2 ? t0 + ((t - t0) * -u0) / (u - u0) : t;
      const at = Math.round(cross);
      const full = r.from != null && r.bins.length >= Math.ceil(binCount(L) * LAP.cover);
      const done = full || !!r.home;
      if (done && r.from != null && at > r.from) lap = { a: r.from, b: at, ms: Math.max(0, at - r.from - r.held), m: Math.round(L), ...(full ? {} : { cut: true as const }) };
      start(at, !done);
      r.side = 'out';
      r.again = true;
    }
  } else if (u < -LAP.back) {
    // rückwärts über den Start (umgedreht): diese Runde beginnt neu
    if (u > -L / 4 && u0 != null && Math.abs(u0) < L / 4) {
      r.from = undefined;
      r.held = 0;
      r.bins = [];
      r.along = undefined;
      r.wait = undefined;
      r.again = false;
    }
    r.side = 'in';
  }

  // abgefahren: nur vorwärts; kleine GPS-Lücken (≤ 10 %) gelten als gefahren, Abkürzungen nicht
  const s = u >= 0 ? u : L + u;
  const n = binCount(L), bin = (x: number) => Math.min(n - 1, Math.max(0, Math.floor((x / L) * n)));
  if (r.from != null) {
    const step = r.along == null ? 0 : s - r.along;
    if (step >= 0) {
      const add: number[] = [];
      for (let k = step <= L / 10 ? bin(s - step) : bin(s); k <= bin(s); k++) if (!r.bins.includes(k)) add.push(k);
      if (add.length) r.bins = [...r.bins, ...add];
    }
  }
  r.along = s;
  r.u = u;
  r.t = t;
  r.pos = { lat: fix.lat, lng: fix.lng };
  let restart: number | undefined;
  if (r.again && u >= LAP.on && u < L / 2) {
    r.again = false;
    restart = u;
  }
  return { run: r, ...(lap ? { lap } : {}), ...(restart != null ? { restart } : {}) };
}

/** Pause von Hand vorbei: Zeit nicht mitzählen, keine Zwischenrechnung über die Lücke */
export const lapPaused = (r: LapRun | undefined, ms: number): LapRun | undefined => r && { ...r, held: r.held + Math.max(0, ms), u: undefined, along: undefined };

/** Vergleich nur mit Runden derselben Länge (unterwegs andere Tour gewählt) */
const same = (a: LapRec, b: LapRec) => !a.cut === !b.cut && Math.abs(a.m - b.m) <= a.m * 0.02;
/** ganze Sekunden – so wird angesagt und verglichen (sonst „gleich schnell“ bei verschiedenen Zeiten) */
export const lapSec = (l: Pick<LapRec, 'ms'>) => Math.round(l.ms / 1000);

/** letzte und schnellste Runde (unterwegs) */
export function lapMarks(laps: LapRec[] | undefined): { n: number; last?: LapRec; best?: LapRec } {
  const last = laps?.[laps.length - 1];
  if (!laps || !last) return { n: 0 };
  return { n: laps.length, last, best: laps.filter((l) => !l.cut && same(l, last.cut ? l : last)).reduce<LapRec | undefined>((a, b) => (!a || b.ms < a.ms ? b : a), undefined) };
}

/** Ansage zur letzten Runde; die erste auf langen Runden bleibt still (dort heißt es „Ziel erreicht“) */
export function lapCall(laps: LapRec[], short: boolean): Spoken | null {
  const last = laps[laps.length - 1];
  if (!last || (laps.length === 1 && !short)) return null;
  if (last.cut) return sayLap(laps.length, lapSec(last), null, false);
  const before = laps.slice(0, -1).filter((l) => same(last, l));
  const prev = before[before.length - 1];
  return sayLap(laps.length, lapSec(last), prev ? lapSec(prev) - lapSec(last) : null, before.length > 1 && before.every((l) => lapSec(l) > lapSec(last)));
}

/** Runden der gespeicherten Tour, die nach dem Kürzen noch ganz drin sind – ab zwei (eine Runde = einfach die Tour) */
export function lapsShown(t: { laps?: LapRec[]; startedAt: number; endedAt?: number }): LapRec[] {
  const l = (t.laps ?? []).filter((x) => x.a >= t.startedAt - 1000 && x.b <= (t.endedAt ?? Infinity) + 1000);
  return l.length > 1 ? l : [];
}

export type LapView = LapRec & { n: number; /** m/s */ speed: number; best: boolean; /** Rückstand auf die schnellste (s) */ behind: number; hr?: number; pw?: number; /** Stück auf dem eigenen Weg (m ab Start) */ span: [number, number] };

/** Runden für die Tour-Seite: Tempo, Abstand zur besten, Ø Puls/Leistung und Stück aus dem eigenen Weg */
export function lapViews(laps: LapRec[], points: { lat: number; lng: number; time: number; seg?: boolean; hr?: number; pw?: number }[]): LapView[] {
  if (!laps.length) return [];
  const cum: number[] = [];
  points.forEach((p, i) => cum.push(i ? cum[i - 1] + (p.seg ? 0 : distance(points[i - 1], p)) : 0));
  const at = (t: number) => {
    const i = points.findIndex((p) => p.time >= t);
    if (i < 0) return cum[cum.length - 1] ?? 0;
    if (!i) return 0;
    const dt = points[i].time - points[i - 1].time;
    return dt > 0 ? cum[i - 1] + ((t - points[i - 1].time) / dt) * (cum[i] - cum[i - 1]) : cum[i];
  };
  const mean = (v: (number | undefined)[]) => {
    const x = v.filter((y): y is number => y != null);
    return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : undefined;
  };
  return laps.map((l, i) => {
    // abgekürzt: kein Vergleich
    const best = Math.min(...laps.filter((x) => same(l, x)).map(lapSec));
    const own = points.filter((p) => p.time >= l.a && p.time <= l.b);
    const hr = mean(own.map((p) => p.hr)), pw = mean(own.map((p) => p.pw));
    return { ...l, n: i + 1, speed: l.ms > 0 ? (l.cut ? at(l.b) - at(l.a) : l.m) / (l.ms / 1000) : 0, best: !l.cut && lapSec(l) === best, behind: l.cut ? 0 : lapSec(l) - best, ...(hr != null ? { hr } : {}), ...(pw != null ? { pw } : {}), span: [at(l.a), at(l.b)] };
  });
}

/** „2:41“ bzw. „1:02:41“ */
export function lapTime(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
}
/** Abstand: „5 s“, „1:12“ */
export const lapGap = (sec: number) => (sec < 60 ? `${sec} s` : lapTime(sec * 1000));
