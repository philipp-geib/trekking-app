// AR: eigene Stelle auf der Tour (Nutzer 30.11.: beim Zurücklaufen kam die AR nicht mit, an der Hecke wies der Pfeil schon nach rechts).
// Vorher: „nächster Punkt der Tour“ mit der Stelle der Navigation als Hinweis – die zählt nur vorwärts (zurück kostet 50 m) → beim Umdrehen
// blieb die Stelle an der Ecke hängen, die ganze Welt wurde um bis zu 40 m dorthin geschoben und der Pfeil verschwand.
// Jetzt ein 1D-Filter (Kalman) auf der Strecke s entlang der Tour (Recherche: PDR + Map-Matching, UnLoc „Ecken als Orientierungspunkte“):
// – GPS ist nur eine Messung im Fenster um die Vorhersage, gewichtet nach Genauigkeit, Abstand und Gehrichtung (an Ecken entscheidet die Richtung)
// – zu Fuß bewegen Schritte (devicemotion) s zwischen den GPS-Punkten: Schritt × cos(Gehrichtung − Richtung der Tour) → zurückgehen = s kleiner,
//   an einer Ecke bleibt s stehen, solange man noch in die alte Richtung geht
// – Abbiegen ist ein Orientierungspunkt: Gehrichtung passt zum Weg nach der Ecke (und nicht mehr zu dem davor) → s an die Ecke, Unsicherheit klein;
//   geht man noch in die alte Richtung, ist man nicht hinter der Ecke (auch wenn das GPS vorauseilt)
import { wrap180, type LatLng } from './geo';
import { turnStep, turnUndo } from './arTurnRules';

const RAD = Math.PI / 180;
const KY = 110540;
const kxAt = (lat: number) => Math.cos(lat * RAD) * 111320;

export type Line = { points: LatLng[]; cumulative: number[] };
/** Ecke der Tour: Stelle (m) und Richtung davor/danach (Grad ab Nord) */
export type Corner = { at: number; inDir: number; outDir: number };
export type Trk = {
  /** Stelle auf der Tour (m) */
  s: number;
  /** Varianz von s (m²) */
  P: number;
  /** Tempo entlang der Tour (m/s, − = zurück) – nur ohne Schritte */
  v: number;
  /** Zeit der letzten GPS-Messung (ms) */
  t: number;
  /** GPS-Messungen in Folge, die nicht passten */
  miss: number;
  /** Schritte zählen (zu Fuß, Sensor liefert) – dann keine Tempo-Vorhersage */
  pdr: boolean;
  /** Schritte in Folge gegen die Tour (Umdrehen erst nach mehreren) */
  backSteps: number;
  /** gegangen seit dem letzten Orientierungspunkt (m) – Schrittlänge ist nie genau, der Fehler wächst mit der Strecke */
  walked: number;
  /** letzter Orientierungspunkt (Ecke, m) und Faktor für die Schrittlänge – zwischen zwei Ecken ist die Strecke genau bekannt */
  mark?: number;
  scale?: number;
  /** weiteste Stelle seit dem letzten Vorwärtsgehen (Hin und zurück: Durchgang nach Gehrichtung, twinStep) */
  peak?: number;
  /** Gehrichtung gerade (Grad, null = steht) – setzt useArTrack, für das Einrasten (lib/arSnap) */
  gait?: number | null;
  /** Schritte in die Richtung nach der nächsten Ecke (m) und letzter Sprung dorthin – lib/arTurnRules */
  turn?: { at: number; walked: number };
  jump?: { from: number; at: number; back: number };
};
export type Fix = { lat: number; lng: number; acc?: number | null; t: number };

const end = (l: Line) => l.cumulative[l.cumulative.length - 1] ?? 0;
/** Winkel zwischen zwei Richtungen ohne Vorzeichen (0…180) */
export const angleDiff = (a: number, b: number) => Math.abs(wrap180(a - b));
/** dasselbe ohne Richtungssinn (0…90): ein Weg ist in beide Richtungen „parallel“ */
export const undir = (a: number, b: number) => {
  const d = angleDiff(a, b);
  return Math.min(d, 180 - d);
};

/** Index des Teilstücks, auf dem s liegt (0 … n−2) */
function segAt(l: Line, s: number) {
  const c = l.cumulative;
  let lo = 0, hi = c.length - 2;
  if (hi < 0) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (c[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function pointOn(l: Line, s: number): LatLng {
  const i = segAt(l, s);
  const a = l.points[i], b = l.points[i + 1] ?? a;
  const span = (l.cumulative[i + 1] ?? 0) - l.cumulative[i];
  const t = span > 0 ? Math.max(0, Math.min(1, (s - l.cumulative[i]) / span)) : 0;
  return { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) };
}

const bear = (a: LatLng, b: LatLng) => {
  const x = (b.lng - a.lng) * Math.cos(a.lat * RAD), y = b.lat - a.lat;
  return ((Math.atan2(x, y) / RAD) % 360 + 360) % 360;
};

/** Richtung des Teilstücks bei s (Grad ab Nord); Nullstücke übersprungen */
export function bearingAt(l: Line, s: number): number {
  let i = segAt(l, s);
  while (i < l.points.length - 2 && l.cumulative[i + 1] - l.cumulative[i] < 0.01) i++;
  return bear(l.points[i], l.points[i + 1] ?? l.points[i]);
}

/** Ecken (Knick ≥ min Grad) mit Richtung 15…3 m davor und 3…15 m danach */
export function cornersOf(l: Line, bends: { along: number; angle: number }[], min = 50): Corner[] {
  const e = end(l);
  return bends
    .filter((b) => Math.abs(b.angle) >= min && b.along > 3 && b.along < e - 3)
    .map((b) => ({
      at: b.along,
      inDir: bear(pointOn(l, Math.max(0, b.along - 15)), pointOn(l, b.along - 3)),
      outDir: bear(pointOn(l, b.along + 3), pointOn(l, Math.min(e, b.along + 15))),
    }));
}

type Cand = { s: number; d: number; dir: number };

/** Lot vom Punkt auf jedes Teilstück zwischen lo und hi (m) */
export function candidates(l: Line, p: LatLng, lo = -Infinity, hi = Infinity): Cand[] {
  const kx = kxAt(p.lat);
  const out: Cand[] = [];
  const i0 = lo === -Infinity ? 0 : segAt(l, Math.max(0, lo));
  const i1 = hi === Infinity ? l.points.length - 2 : segAt(l, hi);
  for (let i = i0; i <= i1; i++) {
    const a = l.points[i], b = l.points[i + 1];
    if (!b) break;
    const ax = (a.lng - p.lng) * kx, ay = (a.lat - p.lat) * KY;
    const dx = (b.lng - a.lng) * kx, dy = (b.lat - a.lat) * KY;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-4) continue;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    out.push({ s: l.cumulative[i] + t * (l.cumulative[i + 1] - l.cumulative[i]), d, dir: ((Math.atan2(dx, dy) / RAD) % 360 + 360) % 360 });
  }
  return out;
}

/** Messfehler entlang der Tour (m): GPS-Genauigkeit, etwas aufgeschlagen (Fehler in der Stadt hängen zusammen, kein weißes Rauschen) */
export const gpsSigma = (acc?: number | null) => Math.max(5, acc ?? 10) * 1.3;

/** Seitlicher Abstand (+ = rechts der Tour) und Versatz in Gehrichtung (+ = voraus) des Punkts zur Stelle s, in Metern */
export function offsetAt(l: Line, s: number, p: LatLng) {
  const q = pointOn(l, s);
  const kx = kxAt(q.lat);
  const ox = (p.lng - q.lng) * kx, oy = (p.lat - q.lat) * KY;
  const b = bearingAt(l, s) * RAD;
  const fx = Math.sin(b), fy = Math.cos(b);
  return { along: ox * fx + oy * fy, cross: ox * fy - oy * fx };
}

const SQ2PI = Math.sqrt(2 * Math.PI);
const phi = (x: number) => Math.exp((-x * x) / 2) / SQ2PI;
/** Normalverteilung (kumuliert), Näherung nach Abramowitz/Stegun 7.1.26 */
function Phi(x: number) {
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/**
 * „Sicher noch vor der Ecke“ (Gehrichtung), aber das GPS meint dahinter: Schätzung s ~ N(s, P) auf s < c abgeschnitten –
 * Mittelwert und Streuung des Rests. Sagt das GPS 2 m hinter der Ecke bei ±13 m, ist man im Mittel ~10 m davor
 * (vorher hart 1 m davor → Abbiegen schien direkt vor den Füßen, Nutzer 30.11. an der Hecke).
 */
export function beforeCorner(s: number, P: number, c: number) {
  const sd = Math.sqrt(Math.max(P, 1e-6));
  const b = (c - s) / sd;
  const lam = b < -6 ? -b : phi(b) / Math.max(1e-12, Phi(b));
  return { s: Math.min(c - 0.5, s - sd * lam), P: Math.max(1, P * (1 - b * lam - lam * lam)) };
}

/**
 * Ecken als Orientierungspunkt: Gehrichtung (nur beim Gehen, sonst null) passt zum Weg nach der Ecke und nicht zu dem davor →
 * man ist um die Ecke (s dorthin, Unsicherheit klein). Passt sie zum Weg davor und nicht zu dem danach → man ist noch nicht hinter der Ecke.
 * Gilt in beide Richtungen (ohne Richtungssinn), also auch beim Zurückgehen.
 */
export function cornerRule(trk: Trk, heading: number | null | undefined, corners: Corner[], gps = false): Trk {
  if (heading == null || !corners.length) return trk;
  const reach = Math.max(10, Math.min(35, 2 * Math.sqrt(trk.P) + 8));
  const near = corners.filter((c) => Math.abs(c.at - trk.s) < reach).sort((a, b) => Math.abs(a.at - trk.s) - Math.abs(b.at - trk.s));
  for (const c of near) {
    const mi = undir(heading, c.inDir), mo = undir(heading, c.outDir);
    if (trk.s < c.at + 0.5 && mo < 30 && mi > 50) {
      // Schrittlänge nachstellen: Strecke zwischen zwei Ecken / gezählte Strecke (weich, nur plausible Werte)
      const ratio = trk.mark != null && trk.walked > 25 ? Math.abs(c.at - trk.mark) / trk.walked : 1;
      const scale = ratio > 0.7 && ratio < 1.4 ? Math.max(0.6, Math.min(1.6, (trk.scale ?? 1) * ratio ** 0.7)) : trk.scale;
      return { ...trk, s: c.at + 1, P: Math.min(trk.P, 4), walked: 0, mark: c.at, scale };
    }
    // noch nicht um die Ecke: nach einer GPS-Messung die abgeschnittene Verteilung (wie weit davor, weiß nur die Streuung),
    // nach einem Schritt nur nicht hinüber (Schritte schieben s sonst um die Ecke)
    // (Streuung bleibt: dieselbe Ecke schneidet bei jeder Messung wieder ab – die Teile sind nicht unabhängig)
    if (gps && mi < 30 && mo > 50 && trk.s > c.at - 2.5 * Math.sqrt(trk.P)) return { ...trk, s: beforeCorner(trk.s, trk.P, c.at).s };
    if (!gps && trk.s > c.at - 0.5 && mi < 30 && mo > 50) return { ...trk, s: c.at - 0.5 };
  }
  return trk;
}

export type FixOpts = {
  /** Gehrichtung (Grad ab Nord) – nur, wenn man sich sicher bewegt, sonst null */
  heading?: number | null;
  /** Stelle aus der Aufzeichnung – nur beim ersten Punkt (Hin und zurück: welches Stück) */
  hint?: number;
  corners?: Corner[];
  bike?: boolean;
};

/** Neue GPS-Messung. */
export function trkFix(prev: Trk | null, l: Line, fix: Fix, o: FixOpts = {}): Trk {
  const r = gpsSigma(fix.acc);
  const h = o.heading;
  const hCost = (c: Cand) => (h == null ? 0 : (Math.min(undir(h, c.dir), 90) / 30) ** 2);
  const total = end(l);
  if (l.points.length < 2) return { s: 0, P: r * r, v: 0, t: fix.t, miss: 0, pdr: !!prev?.pdr, backSteps: 0, walked: 0 };
  const fresh = (): Trk => {
    const cs = candidates(l, fix);
    const best = Math.min(...cs.map((c) => c.d));
    const pick = cs
      .filter((c) => c.d <= best + 25)
      .reduce((a, b) => {
        const cost = (c: Cand) => (c.d / r) ** 2 + hCost(c) + (o.hint != null ? ((c.s - o.hint) / 100) ** 2 : 0);
        return cost(b) < cost(a) ? b : a;
      });
    return cornerRule({ s: pick.s, P: r * r, v: 0, t: fix.t, miss: 0, pdr: !!prev?.pdr, backSteps: 0, walked: 0 }, h, o.corners ?? [], true);
  };
  if (!prev) return fresh();
  const dt = Math.max(0, Math.min(5, (fix.t - prev.t) / 1000));
  const vmax = o.bike ? 20 : 3;
  // Vorhersage: mit Schritten ist s schon da (Schritte haben es bewegt), sonst Tempo × Zeit
  const sPred = Math.max(0, Math.min(total, prev.pdr ? prev.s : prev.s + prev.v * dt));
  const P = prev.P + (prev.pdr ? 0.3 : o.bike ? 9 : 2) * dt;
  const win = 3 * Math.sqrt(P + r * r) + 30;
  const cs = candidates(l, fix, sPred - win, sPred + win);
  const near = cs.filter((c) => c.d <= Math.max(60, 3 * r));
  // weit weg von allem in der Nähe der Vorhersage: neu suchen (anderes Stück, lange abseits)
  if (!near.length) return { ...fresh(), pdr: prev.pdr };
  const S = P + r * r;
  const cost = (c: Cand) => (c.d / r) ** 2 + (c.s - sPred) ** 2 / S + hCost(c);
  const pick = near.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  const y = pick.s - sPred;
  let next: Trk;
  if ((y * y) / S > 9) {
    // passt nicht: einzelne Ausreißer übergehen, nach dreien in Folge neu einrasten
    next = prev.miss >= 2 ? { ...prev, s: pick.s, P: r * r, v: 0, t: fix.t, miss: 0, walked: 0 } : { ...prev, s: sPred, P, t: fix.t, miss: prev.miss + 1 };
  } else {
    const K = P / S;
    const s = sPred + K * y;
    const vMeas = dt > 0.2 ? (s - prev.s) / dt : prev.v;
    const v = prev.pdr ? 0 : Math.max(-vmax, Math.min(vmax, 0.5 * prev.v + 0.5 * vMeas));
    // GPS-Fehler hängen über viele Messungen zusammen (Häuser, Bäume): GPS allein macht s nie genauer als ~0,5 × Messfehler –
    // sonst wird der Filter übermütig (im Browser-Test 1 m bei 12 m Versatz). Eine Ecke als Orientierungspunkt darf genauer sein.
    next = { ...prev, s, P: Math.max((1 - K) * P, Math.min(P, (0.5 * r) ** 2)), v, t: fix.t, miss: 0 };
  }
  next.s = Math.max(0, Math.min(total, next.s));
  const tw = twinStep(prev.peak ?? prev.s, next.s, l, pick.d <= 30);
  if (tw.jumped) next = { ...next, s: tw.s, v: -next.v, walked: 0, mark: undefined, backSteps: 0 };
  next.peak = tw.peak;
  return cornerRule(next, h, o.corners ?? [], true);
}

/**
 * Ein Schritt (Länge len m) in Gehrichtung heading: s rückt um den Anteil entlang der Tour vor.
 * Gegen die Tour erst ab dem dritten Schritt in Folge (einmal zurückschauen beim Gehen soll s nicht zurückschieben).
 */
export function trkStep(trk: Trk, l: Line, step: number, heading: number | null | undefined, corners: Corner[] = []): Trk {
  const len = step * (trk.scale ?? 1);
  // Zufall je Schritt + Schrittlänge bis ~10 % daneben: Varianz wächst mit (0,1 × Strecke)²
  const P = trk.P + (0.2 * len) ** 2 + 0.02 * trk.walked * len;
  const walked = trk.walked + len;
  if (heading == null) return { ...trk, P, walked, pdr: true };
  const c = Math.cos((heading - bearingAt(l, trk.s)) * RAD);
  const backSteps = c < -0.5 ? trk.backSteps + 1 : 0;
  const ds = c < -0.5 && backSteps < 3 ? 0 : len * c;
  const s = Math.max(0, Math.min(end(l), trk.s + ds));
  const moved = turnStep({ ...trk, s, P, v: 0, pdr: true, backSteps, walked }, len, heading, corners, end(l));
  return turnUndo(cornerRule(moved, heading, corners), len, heading, corners);
}

// Doppelt genutzte Stücke (Nutzer 1.12., Screenshot: Hin und zurück auf demselben Weg, früher umgedreht → „Umdrehen · Falsche Richtung“,
// weil die Stelle auf dem Hinweg blieb und dort rückwärts zählte). Läuft die Tour an derselben Stelle mehrmals (Hin/Rück, Lolli, Acht),
// entscheidet die Gehrichtung, welcher Durchgang gilt: geht man auf einem Durchgang ein Stück gegen die Tour und ein anderer verläuft
// hier in Gehrichtung → Stelle dorthin (früher umgedreht = Rest übersprungen, Rest/Ankunft ab dort). Gegen die Tour ohne solchen
// Durchgang bleibt „Falsche Richtung“. In beide Richtungen, damit ein Wechsel durch GPS-Zittern sich selbst wieder aufhebt.

/** so weit (m) gegen die Tour, bevor der Durchgang wechselt – vor „Falsche Richtung“ (30 m) */
export const TWIN_BACK = 20;

/** Stelle eines anderen Durchgangs, der bei s (≤ near m daneben) in Gegenrichtung der Tour läuft – oder null. */
export function twinPass(l: Line, s: number, near = 20): number | null {
  if (l.points.length < 2) return null;
  const at = pointOn(l, s);
  const walk = bearingAt(l, s) + 180;
  let best: number | null = null;
  for (const c of candidates(l, at)) {
    // eigenes Stück (auch eine enge Wende) zählt nicht
    if (c.d > near || Math.abs(c.s - s) < 40 || angleDiff(c.dir, walk) > 40) continue;
    if (best == null || Math.abs(c.s - s) < Math.abs(best - s)) best = c.s;
  }
  return best;
}

/** Weiteste Stelle seit dem letzten Vorwärtsgehen und ggf. Wechsel auf den passenden Durchgang. */
export function twinStep(peak: number | undefined, s: number, l: Line, onRoute: boolean): { s: number; peak: number; jumped: boolean } {
  if (!onRoute || peak == null) return { s, peak: s, jumped: false };
  const top = Math.max(peak, s);
  if (top - s < TWIN_BACK) return { s, peak: top, jumped: false };
  const tw = twinPass(l, s);
  return tw == null ? { s, peak: top, jumped: false } : { s: tw, peak: tw, jumped: true };
}
