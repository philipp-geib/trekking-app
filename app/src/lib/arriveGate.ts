// Ankunft (Nutzer 16.12.: „Ziel erreicht“ nach 1 s / 2 m; Nutzer 25.12.: „erst abgeschlossen, wenn ich so oft durchs Ziel bin wie geplant – bei
// einer 8 zwei Mal … bei einer normalen Runde abgekürzt und wieder am Ziel: egal, keine Prozent-Regel“).
// Rein (ohne React/Netz), genutzt von der App (lib/tracking) und der Hülle (ios-shell src/guide.ts → Live-Aktivität, Ansage).
//  1. Aus der GEPLANTEN Linie: wie oft führt sie durchs Ziel (`goalOf`: Runde/Strecke 1, Acht 2, Kleeblatt 3)?
//  2. Unterwegs zählt ein Durchgang, wenn man wirklich weg war (`leave`) und dann ins Ziel kommt; beim so-vielten ist man da.
// Schutz ohne Prozente: am Start stehen/um den Block (weg = halbe Entfernung der kürzesten Schleife, höchstens 500 m), Tour führt knapp am Ziel
// vorbei (Zielkreis wird kleiner als dieser Abstand), einzelner GPS-Sprung (mehrere Messungen), erste 30 s.
import { distance, type LatLng } from './geo';

/** Rundtour: Ziel nah am Start (m) – dann führt die Navigation nach dem Ziel weiter dorthin zurück (Zusatzschleife) */
export const ROUND_AT = 200;

export const ARRIVE = {
  /** nach dem Start so lange (ms) keine Ankunft */
  quietMs: 30000,
  /** so viele Messungen … */
  fixes: 3,
  /** … über so viele ms am Stück */
  holdMs: 5000,
  /** bis hier (m) führt die geplante Linie durchs Ziel, darüber nur daran vorbei */
  through: 25,
  /** weiter weg als das (m) muss man nie gewesen sein */
  leaveMax: 500,
  /** so viele Messungen auf einer Schleife = gefahren */
  legFixes: 3,
};

export type ArriveFix = LatLng & { time: number; accuracy?: number | null };
type Line = { id: string; length: number; points: LatLng[]; cumulative: number[] };

/** Ziel der geplanten Linie: Zielkreis `r`, `leave` = so weit weg gewesen, `marks` = Stelle (m) jedes Durchgangs, der letzte = Ende */
export type Goal = { r: number; /** Kreis ohne „knapp vorbei“ */ wide: number; leave: number; marks: number[] };
const goals = new WeakMap<LatLng[], Map<number, Goal>>();

/** Abstand Punkt – Strecke (m) und Stelle darauf (0–1) */
function toSegment(p: LatLng, a: LatLng, b: LatLng): { d: number; t: number } {
  const ky = 111195, kx = ky * Math.cos((p.lat * Math.PI) / 180);
  const ax = (a.lng - p.lng) * kx, ay = (a.lat - p.lat) * ky;
  const dx = (b.lng - a.lng) * kx, dy = (b.lat - a.lat) * ky;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return { d: Math.hypot(ax + t * dx, ay + t * dy), t };
}

type Visit = { d: number; along: number; /** größte Entfernung davor */ far: number };
/** Annäherungen ans Ziel (≤ `r`), dazwischen mindestens `away` weg; `start` = beginnt schon am Ziel */
function visitsOf(l: Line, r: number, away: number): { list: Visit[]; start: boolean } {
  const end = l.points[l.points.length - 1];
  const list: Visit[] = [];
  let far = distance(l.points[0], end);
  const start = far <= r;
  if (start) list.push({ d: far, along: 0, far: 0 });
  for (let i = 1; i < l.points.length; i++) {
    const a = l.points[i - 1], b = l.points[i], c0 = l.cumulative[i - 1], len = l.cumulative[i] - c0;
    const m = toSegment(end, a, b);
    if (m.d <= r) {
      far = Math.max(far, distance(a, end));
      const last = list[list.length - 1];
      if (!last || far >= away) list.push({ d: m.d, along: c0 + m.t * len, far });
      else if (m.d < last.d && !(start && list.length === 1)) (last.d = m.d, last.along = c0 + m.t * len);
      far = 0;
    }
    far = Math.max(far, distance(b, end));
  }
  return { list, start };
}

export function goalOf(l: Line, radius: number): Goal {
  const known = goals.get(l.points) ?? new Map<number, Goal>();
  const hit = known.get(radius);
  if (hit) return hit;
  let r = radius;
  const reach = Math.max(...l.points.map((p) => distance(p, l.points[l.points.length - 1])));
  // winzige Runde: Zielkreis passt sich an
  if (reach < Math.max(2 * r, 100)) r = Math.max(5, reach / 3);
  const wide = r;
  const away = Math.min(Math.max(2 * r, 100), reach);
  const { list, start } = visitsOf(l, r, away);
  const all = start ? list.slice(1) : list;
  const legs = all.length ? all : [{ d: 0, along: l.length, far: reach }];
  // knapp vorbei ist kein Durchgang: Kreis so klein, dass man dort nicht hineinfährt
  const near = legs.slice(0, -1).filter((v) => v.d > ARRIVE.through);
  if (near.length) r = Math.max(15, Math.min(r, Math.min(...near.map((v) => v.d)) - 15));
  const real = legs.filter((v, i) => i === legs.length - 1 || v.d <= ARRIVE.through);
  const g: Goal = {
    r,
    wide,
    leave: Math.max(1.2 * r, Math.min(ARRIVE.leaveMax, Math.min(...real.map((v) => v.far)) / 2)),
    marks: real.map((v, i) => (i === real.length - 1 ? l.length : v.along)),
  };
  known.set(radius, g);
  goals.set(l.points, known);
  return g;
}

export type ArriveGate = {
  routeId: string;
  /** Länge der Linie: unterwegs neu berechnet (Kennung bleibt) = neu zählen */
  len?: number;
  startedAt: number;
  /** seit dem letzten Durchgang weit genug weg gewesen */
  left: boolean;
  /** Messungen in Folge weit weg */
  out: number;
  /** Durchgänge */
  passes: number;
  /** Messungen je Schleife der geplanten Linie */
  legs: number[];
  leg?: number;
  hits: number;
  firstHit?: number;
  arrived: boolean;
  /** letzte Messung */
  last?: LatLng & { time: number };
};

export const newGate = (routeId: string, startedAt: number, len?: number): ArriveGate => ({ routeId, ...(len != null ? { len } : {}), startedAt, left: false, out: 0, passes: 0, legs: [], hits: 0, arrived: false });

/**
 * Nächste Messung. `along` = Stelle auf der Tour (projiziert), `off` = Abstand zur Linie, `radius` = Ankunftsradius (m). Einmal angekommen bleibt `arrived`.
 * `passes` steigt bei jedem Durchgang (auch beim letzten).
 */
export function arriveStep(g: ArriveGate, fix: ArriveFix, route: Line, along: number | undefined, off: number | undefined, radius: number): ArriveGate {
  if (g.arrived || route.points.length < 2 || !(route.length > 0)) return g;
  if (fix.accuracy != null && fix.accuracy > Math.max(50, radius)) return g.hits ? { ...g, hits: 0, firstHit: undefined } : g;
  const goal = goalOf(route, radius);
  const end = route.points[route.points.length - 1];
  const n = goal.marks.length;
  const d = distance(fix, end);
  const next: ArriveGate = { ...g, last: { lat: fix.lat, lng: fix.lng, time: fix.time } };

  // welche Schleife man gerade fährt
  if (d > goal.r && along != null && (off ?? Infinity) <= 30) {
    const k = goal.marks.findIndex((m) => along < m);
    if (k >= 0) {
      if ((g.legs[k] ?? 0) < ARRIVE.legFixes) next.legs = goal.marks.map((_, i) => (g.legs[i] ?? 0) + (i === k ? 1 : 0));
      next.leg = k;
    }
  }
  if (d > goal.leave) {
    next.out = g.out + 1;
    if (next.out >= 2) next.left = true;
  } else next.out = 0;

  // alle Schleifen gefahren, aber ein Durchgang nicht gezählt (Mitte umfahren, GPS weg) bzw. kurz vor dem Ziel stehen geblieben: am Ende der Linie ist man da
  const done = next.leg === n - 1 && goal.marks.every((_, i) => (next.legs[i] ?? 0) >= ARRIVE.legFixes) && along != null && route.length - along <= goal.wide && d <= goal.wide;
  // zwischen zwei Messungen durchgefahren (schnell, kleiner Kreis) – nicht bei einem GPS-Sprung
  const dt = g.last ? (fix.time - g.last.time) / 1000 : 0;
  const crossed = !!g.last && dt > 0 && dt <= 10 && distance(g.last, fix) / dt < 40 && toSegment(end, g.last, fix).d <= goal.r;
  const inside = next.left && fix.time - g.startedAt >= ARRIVE.quietMs && (d <= goal.r || crossed || done);
  const last = done || g.passes + 1 >= n;
  if (!inside) {
    // schnell durchs Ziel: schon wieder draußen
    if (g.hits >= 2 && next.left && g.firstHit != null) return pass({ ...next, hits: 0, firstHit: undefined }, last);
    next.hits = 0;
    next.firstHit = undefined;
    return next;
  }
  next.firstHit = g.firstHit ?? fix.time;
  next.hits = g.hits + 1;
  if (last ? next.hits >= ARRIVE.fixes && fix.time - next.firstHit >= ARRIVE.holdMs : next.hits >= 2) return pass(next, last);
  return next;
}

const pass = (g: ArriveGate, last: boolean): ArriveGate => ({ ...g, passes: g.passes + 1, left: false, out: 0, hits: 0, firstHit: undefined, ...(last ? { arrived: true } : {}) });

/** Stand gehört zu dieser Linie und Aufzeichnung */
export const gateFor = (g: ArriveGate | undefined, route: { id: string; length: number }, startedAt: number): ArriveGate =>
  g && g.routeId === route.id && g.startedAt === startedAt && Math.abs((g.len ?? route.length) - route.length) < 1 ? g : newGate(route.id, startedAt, route.length);

/** Nach einem Durchgang, der noch nicht das Ziel ist: Stelle (m), an der es weitergeht – Beginn der ersten noch nicht gefahrenen Schleife */
export function passAlong(g: ArriveGate, route: Line, radius: number, along: number | undefined): number {
  const marks = goalOf(route, radius).marks;
  const k = marks.findIndex((_, i) => (g.legs[i] ?? 0) < ARRIVE.legFixes);
  const from = k > 0 ? marks[k - 1] : k === 0 ? 0 : marks[Math.min(g.passes, marks.length) - 1];
  // die Stelle steht schon richtig (knapp davor oder schon in der Schleife)
  return along != null && Math.abs(along - from) <= 2 * radius ? along : from;
}

/** Im Ziel beim letzten geplanten Durchgang (für die Runden: diese ist zu Ende, auch abgekürzt) */
export const lastPass = (g: ArriveGate, route: Line, radius: number): boolean =>
  g.arrived || (g.left && g.hits > 0 && g.passes + 1 >= goalOf(route, radius).marks.length);
