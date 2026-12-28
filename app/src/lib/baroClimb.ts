// Höhenmeter vom Barometer wie Strava (Nutzer 3.12.): Strava nimmt bei Geräten mit Barometer dessen Höhe, glättet und zählt ab 2 m
// (ohne Barometer: Höhenmodell, ab 10 m). Luftdruck ändert sich um ~0,12 hPa je Meter → Unterschiede auf ~1 m genau; die absolute Höhe
// schwankt mit dem Wetter, deshalb wird sie am Höhenmodell (bzw. GPS) ausgerichtet. Rein, ohne Store.
import type { TrackPoint } from './types';

/** Höhe (m) aus dem Luftdruck (internationale Höhenformel, Bezug 1013,25 hPa) – nur Unterschiede zählen */
export const pressureHeight = (hPa: number) => 44330.77 * (1 - (hPa / 1013.25) ** 0.190263);

/** Lücke ohne Luftdruck, über die noch zeitlich gemittelt wird (ms); länger = neu beginnen */
const GAP = 120_000;

/**
 * Höhen (m, relativ) je Punkt aus dem Luftdruck, fehlende über die Zeit gemittelt.
 * null = zu wenig Werte (< 80 % der Punkte, z. B. Browser oder Handy ohne Barometer).
 */
export function baroHeights(points: TrackPoint[]): (number | null)[] | null {
  const have = points.filter((p) => p.bar != null && Number.isFinite(p.bar)).length;
  if (points.length < 2 || have < points.length * 0.8) return null;
  const known = points.map((p) => (p.bar != null && Number.isFinite(p.bar) ? pressureHeight(p.bar) : null));
  return known.map((h, i) => {
    if (h != null) return h;
    let a = i - 1, b = i + 1;
    while (a >= 0 && known[a] == null) a--;
    while (b < known.length && known[b] == null) b++;
    const t = points[i].time;
    const A = a >= 0 && t - points[a].time <= GAP ? a : -1, B = b < known.length && points[b].time - t <= GAP ? b : -1;
    if (A >= 0 && B >= 0) return known[A]! + ((known[B]! - known[A]!) * (t - points[A].time)) / (points[B].time - points[A].time || 1);
    return A >= 0 ? known[A] : B >= 0 ? known[B] : null;
  });
}

/** Absolute Höhen: relative Barometer-Höhen um den Median des Abstands zu `ref` (Höhenmodell bzw. GPS) verschoben. */
export function anchor(rel: (number | null)[], ref: (number | null | undefined)[]): (number | null)[] {
  const d = rel.map((h, i) => (h != null && ref[i] != null && Number.isFinite(ref[i]!) ? ref[i]! - h : null)).filter((v): v is number => v != null).sort((x, y) => x - y);
  const off = d.length ? d[Math.floor(d.length / 2)] : 0;
  return rel.map((h) => (h == null ? null : h + off));
}

/**
 * Auf/Ab aus Barometer-Höhen: über ±10 s gemittelt (Rauschen ~0,1–0,3 m), dann 2 m Schwelle wie Strava.
 * Pausen-Grenzen (`seg`) und Lücken ohne Wert beginnen neu.
 */
export function baroClimb(points: TrackPoint[], heights: (number | null)[], win = 10_000, threshold = 2): { up: number; down: number } {
  let up = 0, down = 0;
  const parts: { t: number; h: number }[][] = [];
  points.forEach((p, i) => {
    const h = heights[i];
    if (h == null) return parts.push([]);
    if (p.seg || !parts.length) parts.push([]);
    parts[parts.length - 1].push({ t: p.time, h });
  });
  for (const part of parts) {
    if (part.length < 2) continue;
    let a = 0, b = 0, sum = 0;
    const sm = part.map((q) => {
      while (b < part.length && part[b].t <= q.t + win) sum += part[b++].h;
      while (part[a].t < q.t - win) sum -= part[a++].h;
      return sum / (b - a);
    });
    let ref = sm[0];
    for (const e of sm) {
      if (e - ref >= threshold) (up += e - ref), (ref = e);
      else if (ref - e >= threshold) (down += ref - e), (ref = e);
    }
  }
  return { up: Math.round(up), down: Math.round(down) };
}

/**
 * Steigung jetzt aus dem Luftdruck (Nutzer 11.12.: „wie der Radcomputer“): Höhenunterschied über die letzten ~50 m Strecke,
 * Enden je über 3 Messungen gemittelt (Rauschen ~0,2 m). null = kein frischer Luftdruck (Browser, Handy ohne Barometer),
 * zu wenig Strecke oder Stillstand. `now` für Tests.
 */
export function baroGrade(points: TrackPoint[], dist = 50, now = Date.now()): number | null {
  const n = points.length;
  const last = points[n - 1];
  if (n < 4 || last.bar == null || now - last.time > 15_000) return null;
  const h = (i: number) => {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - 1); k <= Math.min(n - 1, i + 1); k++)
      if (points[k].bar != null) {
        s += pressureHeight(points[k].bar!);
        c++;
      }
    return c ? s / c : null;
  };
  let d = 0;
  for (let i = n - 2; i >= 0; i--) {
    const a = points[i], b = points[i + 1];
    const dy = (b.lat - a.lat) * 111_320, dx = (b.lng - a.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
    d += Math.hypot(dx, dy);
    if (last.time - a.time > 120_000) return null; // zu langsam/Pause: kein Wert
    if (d >= dist) {
      const h0 = h(i), h1 = h(n - 1);
      return h0 != null && h1 != null ? ((h1 - h0) / d) * 100 : null;
    }
  }
  return null;
}
