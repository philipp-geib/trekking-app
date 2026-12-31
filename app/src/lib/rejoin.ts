// Zurück zur Tour (Nutzer 21.11.: „man verfährt sich ja schon häufiger mal“): abseits der Tour mit Netz den Weg zum
// nächstmöglichen Punkt der Tour voraus berechnen (BRouter wie im Planer) und darauf führen. Reine Rechnung, testbar.
import { cumulativeDistances, distance, matchRoute, pointAlong, type LatLng } from './geo';
import { findBends, nextGuide, sampleRoute, upcomingGuides, type Guide } from './turns';

/**
 * Ab hier gilt man als abseits (m) bzw. wieder auf der Tour. Im Ort liegt die Parallelstraße oft nur ~30 m daneben (Nutzer 30.11.:
 * kein neuer Weg zum Ziel) → je nach GPS-Genauigkeit 30–60 m.
 */
export const offAt = (accuracy?: number | null) => Math.min(60, Math.max(30, (accuracy ?? 15) * 2));
export const BACK_AT = 15;

/**
 * Index des Tourpunkts, zu dem es zurückgeht: der nächste zum Standort, aber nicht hinter dem bisherigen Fortschritt
 * (bis 50 m zurück erlaubt) – sonst schickt die Rechnung einen den schon gemachten Weg zurück.
 */
export function rejoinTarget(points: LatLng[], cumulative: number[], pos: LatLng, along: number): number {
  let best = -1, bestD = Infinity;
  for (let i = 0; i < points.length; i++) {
    if (cumulative[i] < along - 50) continue;
    const d = distance(points[i], pos);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best < 0 ? points.length - 1 : best;
}

/**
 * Mögliche Wiedereinstiege: der nächste Punkt voraus (`rejoinTarget`), Punkte weiter vorn auf der Tour (+300 m, +700 m, +1,5 km) und nahe am Ende das Ziel –
 * oft ist „die nächste rechts“ kürzer als zurück zur Stelle, an der man abgebogen ist (Nutzer 24.11.).
 */
export function rejoinCandidates(points: LatLng[], cumulative: number[], pos: LatLng, along: number, fromStart = false): number[] {
  // auf dem Weg zum Start (weit weg gestartet): Start, dann wie sonst ein paar Einstiege dahinter
  const first = fromStart ? 0 : rejoinTarget(points, cumulative, pos, along);
  const out = [first];
  const air = distance(points[first], pos);
  for (const ahead of [300, 700, 1500]) {
    const want = cumulative[first] + ahead;
    if (want > cumulative[cumulative.length - 1]) break;
    let i = first;
    while (i < points.length - 1 && cumulative[i] < want) i++;
    // nur, was nicht viel weiter weg liegt als der nächste Punkt plus der gesparte Weg
    if (distance(points[i], pos) <= air + ahead && !out.includes(i)) out.push(i);
  }
  // nahe am Ende auch direkt zum Ziel (Nutzer 30.11.: „neue Planung zum Ziel, nicht zurücklaufen“) – nur im Bereich der Sprünge oben,
  // sonst kürzte eine Rundtour über den Start ab
  const last = points.length - 1;
  if (cumulative[last] - cumulative[first] <= 1500 && !out.includes(last)) out.push(last);
  return out;
}

/**
 * Bester Wiedereinstieg: kürzester Gesamtweg = Rückweg + Rest der Tour ab dort. `options` = Länge des Rückwegs je Kandidat
 * (null = kein Weg gefunden). Gibt die Stelle in `options` zurück, -1 = keiner.
 */
export function bestRejoin(options: { index: number; length: number | null }[], cumulative: number[]): number {
  let best = -1, cost = Infinity;
  options.forEach((o, k) => {
    if (o.length == null) return;
    const c = o.length - cumulative[o.index];
    // knapp gleich (< 30 m) → früher einsteigen (weniger Umweg auf fremden Wegen)
    if (c < cost - 30) {
      cost = c;
      best = k;
    }
  });
  return best;
}

/**
 * `goal` = führt direkt zum Ziel statt zurück auf die Tour. `at` = Stelle auf der Tour (m), an der man wieder einsteigt – das Stück der Tour
 * davor lässt man aus (Karte gestrichelt, lib/missedWay, Nutzer 27.12.). `block` = Weg um eine Sperre (lib/blocks).
 */
export type Rejoin = { points: LatLng[]; cumulative: number[]; length: number; goal?: boolean; /** Weg zum Start der Tour */ start?: boolean; at?: number; block?: boolean; /** Weg voraus aus den Kacheln (lib/wayAhead) */ near?: boolean; /** Tour gleich hinter dem Einstieg: damit der Hinweis dort schon „links“ sagt */ tail?: LatLng[] };

export function makeRejoin(points: LatLng[], goal = false, start = false, at?: number, block = false): Rejoin {
  const cumulative = cumulativeDistances(points);
  return { points, cumulative, length: cumulative[cumulative.length - 1] ?? 0, ...(goal ? { goal } : {}), ...(start ? { start } : {}), ...(at != null ? { at } : {}), ...(block ? { block } : {}) };
}

/** Weg voraus zurück auf die Tour (lib/wayAhead, `tour.leave.ahead`) als Rückweg */
export function aheadRejoin(a: { points: LatLng[]; at: number }, route: { points: LatLng[]; cumulative: number[]; length: number }): Rejoin {
  const to = Math.min(route.length, a.at + 40);
  return { ...makeRejoin(a.points, false, false, a.at), near: true, tail: [...route.points.filter((_, i) => route.cumulative[i] > a.at + 0.5 && route.cumulative[i] < to), pointAlong(route.points, route.cumulative, to)] };
}

/** Hinweis auf dem Rückweg: nächste Abzweigung bzw. „Zurück zur Tour“ mit Reststrecke; null = zu weit vom Rückweg weg. */
const prepared = new WeakMap<Rejoin, { s: ReturnType<typeof sampleRoute>; bends: ReturnType<typeof findBends>; length: number }>();

function prep(r: Rejoin) {
  // Abtasten + Knicke je Rückweg einmal (vorher mit jeder GPS-Messung neu)
  let pre = prepared.get(r);
  if (!pre) {
    const points = r.tail ? [...r.points, ...r.tail] : r.points, cumulative = r.tail ? cumulativeDistances(points) : r.cumulative;
    const s = sampleRoute(points, cumulative);
    prepared.set(r, (pre = { s, bends: findBends(s), length: cumulative[cumulative.length - 1] ?? 0 }));
  }
  return pre;
}

const toText = (r: Rejoin) => (r.goal ? 'zum Ziel' : r.start ? 'zum Start' : 'zurück zur Tour');

export function rejoinGuide(r: Rejoin, pos: LatLng, roads: LatLng[][] = []): (Guide & { left: number }) | null {
  const m = matchRoute(pos, r.points, r.cumulative);
  if (!m || m.distance > 80) return null;
  const pre = prep(r);
  const g = nextGuide(pre.s, pre.bends, roads, m.along, pre.length);
  const left = Math.max(0, r.length - m.along);
  const to = toText(r);
  if (g.kind === 'finish' || g.kind === 'straight') return { ...g, kind: 'straight', dist: left, text: to[0].toUpperCase() + to.slice(1), icon: 'map-marker-path', left };
  return { ...g, text: `${g.text} · ${to}`, left };
}

/**
 * Liste beim Antippen des Hinweises auf dem Rückweg: dessen Abbiegungen, zuletzt Ziel bzw. „Zurück zur Tour“ mit Reststrecke.
 * (Vorher die Tour-Liste ab der Tour-Stelle – abseits stimmt die nicht, Nutzer 17.12.: „Ziel 0 m“ mitten in der Stadt.)
 */
export function rejoinList(r: Rejoin, pos: LatLng): Guide[] | null {
  const m = matchRoute(pos, r.points, r.cumulative);
  if (!m || m.distance > 80) return null;
  const pre = prep(r);
  const list = upcomingGuides(pre.s, pre.bends, [], m.along, pre.length);
  const last = list[list.length - 1];
  if (!r.goal) {
    const to = toText(r);
    list[list.length - 1] = { ...last, kind: 'straight', dist: Math.max(0, r.length - m.along), text: to[0].toUpperCase() + to.slice(1), icon: 'map-marker-path' };
  }
  return list;
}

/**
 * Nur der Teil des Rückwegs, der noch vor einem liegt (Nutzer 30.11.: Gelaufenes nicht mehr gestrichelt). `along` = Stelle auf dem Rückweg (m);
 * null, wenn kaum noch etwas übrig ist (< `least` m, man ist praktisch auf der Tour). Der Weg voraus aus den Kacheln bleibt bis zum Einstieg stehen (Nutzer 29.12.).
 */
export function rejoinAhead(r: Rejoin, along: number, least = r.near ? 2 : 20): LatLng[] | null {
  if (r.length - along < least) return null;
  if (along <= 0) return r.points;
  const out = [pointAlong(r.points, r.cumulative, along)];
  r.points.forEach((p, i) => {
    if (r.cumulative[i] > along) out.push(p);
  });
  return out.length > 1 ? out : null;
}
