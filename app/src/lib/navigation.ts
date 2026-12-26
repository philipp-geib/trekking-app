// Toleranzbereich um die Route: Liegt man noch drin, am Rand, draußen oder weit draußen?
// Reine Logik ohne Geräte-Zugriffe, damit sie sich testen lässt.
import { bearing, distance, matchRoute, pointAlong, type LatLng, type RouteMatch } from './geo';
import { twinStep } from './arTrack';

export type NavStatus = 'on' | 'edge' | 'off' | 'far';
export type Alert = 'edge' | 'off' | 'far' | 'back' | 'reminder';

export type HintSettings = {
  /** Toleranz in Metern („Abenteuerlust“), 100–1000 */
  tolerance: number;
  /** Hinweis, wenn man sich dem Rand nähert (leise) */
  edge: boolean;
  /** Warnung beim Verlassen */
  off: boolean;
  /** eindringliche Warnung, wenn man weit (doppelte Toleranz) draußen ist */
  far: boolean;
  /** Erinnerung, solange man draußen ist; 0 = aus */
  reminderMinutes: number;
};

export type NavState = {
  status: NavStatus;
  along?: number;
  /** weiteste Stelle seit dem letzten Vorwärtsgehen (Hin und zurück: Durchgang nach Gehrichtung, lib/arTrack twinStep) */
  peak?: number;
  distance?: number;
  /** Richtung zum nächsten Punkt der Route */
  bearingToRoute?: number;
  nearest?: LatLng;
  /** Zeitpunkt des Verlassens */
  offSince?: number;
  lastAlertAt?: number;
  /** Anzahl aufeinanderfolgender Messungen außerhalb (gegen GPS-Ausreißer) */
  outsideCount: number;
  /** weit weg von der Tour gestartet (Nutzer 9.12.): Stelle bleibt am Start, Abstand/Rückweg zum Start, keine Abseits-Warnungen */
  approach?: boolean;
  /** seit wann (ms) man auf dem Weg zum Start schon auf der Tour ist (mittendrin eingestiegen) */
  approachOn?: number;
  /** Stelle und Punkt der Tour, an der man sie zuletzt verlassen hat (> AWAY m) – zum Erkennen einer Abkürzung */
  away?: { along: number; point: LatLng };
};

/** neben der Tour ab (m) bzw. wieder drauf bis (m) – für „Abgekürzt“, unabhängig von der Toleranz */
const AWAY = 50;
const ONTO = 30;
/** Abkürzung erst ab so viel ausgelassener Tour (m), und nur wenn sie deutlich länger ist als die Luftlinie dazwischen (Umleitung ≠ Abkürzung) */
export const SKIP_MIN = 500;

/** Ausgelassene Tour (m) beim Wiedereinstieg bzw. Wechsel auf einen späteren Durchgang – oder 0. */
export function skippedBy(fromAlong: number, fromPoint: LatLng, toAlong: number, toPoint: LatLng): number {
  const skip = toAlong - fromAlong;
  return skip >= SKIP_MIN && skip > 2 * distance(fromPoint, toPoint) ? skip : 0;
}

/** „… neben der Tour“ zeigen und Abbiegen nicht mehr ansagen ab (m) – Chip in der App und Sperrbildschirm (ios-shell/src/guide.ts), unabhängig von der Warnung */
export const OFF_SHOW = 60;

export const initialNav: NavState = { status: 'on', outsideCount: 0 };

export type Fix = LatLng & { accuracy?: number | null; time: number };
export type RouteGeometry = { points: LatLng[]; cumulative: number[] };

const rank: Record<NavStatus, number> = { on: 0, edge: 1, off: 2, far: 3 };

export function classify(distance: number, tolerance: number, current: NavStatus): NavStatus {
  // Zurück gilt erst ein Stück innerhalb der Grenze, sonst flackert es am Rand.
  const back = current === 'off' || current === 'far' ? 0.85 : 1;
  if (distance > 2 * tolerance) return 'far';
  if (distance > tolerance * back) return current === 'on' || current === 'edge' ? (distance > tolerance ? 'off' : current) : 'off';
  if (distance > 0.75 * tolerance) return 'edge';
  return 'on';
}

/** Ab so weit weg (m) beim Start gilt: erst zum Start der Tour (Nutzer 9.12.: 334 km weg zeigte „103 / 106 km“, Anstieg 9 von 9). */
export const APPROACH_AT = 1000;
/** Auf dem Weg zum Start angekommen: so nah am Start (m Tour) bzw. so lange (ms) mittendrin auf der Tour */
const APPROACH_START = 500;
const APPROACH_JOIN = 30000;

export function step(state: NavState, fix: Fix, route: RouteGeometry, settings: HintSettings): { state: NavState; match: RouteMatch | null; alerts: Alert[]; /** gerade abgekürzt: ausgelassene Tour (m) */ skipped?: number } {
  // ohne bisherigen Stand am Anfang suchen: bei Runden liegt das Ende am Start (sonst wirkte die Tour sofort fertig)
  let match = matchRoute(fix, route.points, route.cumulative, state.along ?? 0);
  if (!match) return { state, match, alerts: [] };
  // weit weg gestartet: erst zum Start – Stelle bleibt 0 (sonst zählte der nächste Punkt irgendwo auf der Tour als Fortschritt)
  if (state.approach || (state.along == null && match.distance > APPROACH_AT)) {
    const on = match.distance <= 50;
    const since = on ? state.approachOn ?? fix.time : undefined;
    const arrived = on && (match.along <= APPROACH_START || fix.time - since! >= APPROACH_JOIN);
    if (!arrived) {
      const start = route.points[0];
      const d = distance(fix, start);
      return {
        state: { ...state, approach: true, approachOn: since, along: 0, peak: 0, distance: d, nearest: start, bearingToRoute: bearing(fix, start), status: d > 2 * settings.tolerance ? 'far' : 'off', offSince: undefined, outsideCount: 0 },
        match,
        alerts: [],
      };
    }
    // angekommen: ab hier normal (mittendrin eingestiegen → dort weiter)
    state = { ...state, approach: undefined, approachOn: undefined, status: 'on', outsideCount: 0, along: match.along, peak: match.along };
  }
  // auf einem doppelt genutzten Stück gegen die Tour → der Durchgang, der hier in Gehrichtung läuft
  const top = state.along == null ? undefined : state.peak ?? state.along;
  const tw = twinStep(top, match.along, route, match.distance <= 30);
  let skipped = 0;
  if (tw.jumped) {
    const point = pointAlong(route.points, route.cumulative, tw.s);
    const i = route.cumulative.findIndex((c) => c > tw.s);
    // Hin und zurück früher umgedreht: der Teil bis zur Wende fällt weg
    if (top != null) skipped = skippedBy(top, pointAlong(route.points, route.cumulative, top), tw.s, point);
    match = { along: tw.s, point, distance: distance(fix, point), segment: i < 1 ? route.points.length - 2 : i - 1 };
  }
  const next: NavState = {
    ...state,
    along: match.along,
    peak: tw.peak,
    distance: match.distance,
    nearest: match.point,
    bearingToRoute: bearing(fix, match.point),
  };
  // Ungenaue Messungen ändern nichts am Status.
  const maxAccuracy = Math.max(50, settings.tolerance * 0.75);
  if (fix.accuracy != null && fix.accuracy > maxAccuracy) return { state: next, match, alerts: [] };
  // Abkürzung (Acht, Schleife ausgelassen): Tour verlassen, weiter vorn wieder drauf
  if (match.distance > AWAY && !state.away && state.along != null && state.nearest) next.away = { along: state.along, point: state.nearest };
  else if (match.distance <= ONTO && state.away) {
    skipped ||= skippedBy(state.away.along, state.away.point, match.along, match.point);
    next.away = undefined;
  }
  if (skipped) next.away = undefined;

  let status = classify(match.distance, settings.tolerance, state.status);
  let pending = false;
  if (rank[status] >= rank.off && rank[state.status] < rank.off) {
    // Erst nach zwei Messungen in Folge draußen gilt man als abgekommen.
    next.outsideCount = state.outsideCount + 1;
    if (next.outsideCount < 2) {
      status = state.status === 'on' ? 'edge' : state.status;
      pending = true;
    }
  } else if (rank[status] < rank.off) {
    next.outsideCount = 0;
  }
  next.status = status;

  const alerts: Alert[] = [];
  const was = state.status;
  if (status !== was) {
    if (status === 'edge' && was === 'on' && settings.edge && !pending) alerts.push('edge');
    if (status === 'off' && rank[was] < rank.off && settings.off) alerts.push('off');
    if (status === 'far' && was !== 'far' && settings.far) alerts.push('far');
    if (rank[status] < rank.off && rank[was] >= rank.off) alerts.push('back');
  }
  if (rank[status] >= rank.off) {
    next.offSince = rank[was] >= rank.off ? state.offSince ?? fix.time : fix.time;
    const reminder = settings.reminderMinutes * 60000;
    if (!alerts.length && reminder > 0 && state.lastAlertAt != null && fix.time - state.lastAlertAt >= reminder && (settings.off || settings.far)) {
      alerts.push('reminder');
    }
  } else {
    next.offSince = undefined;
  }
  if (alerts.length) next.lastAlertAt = fix.time;
  return { state: next, match, alerts, ...(skipped ? { skipped } : {}) };
}
