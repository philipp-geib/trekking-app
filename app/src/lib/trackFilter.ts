// Welche GPS-Messung wird ein Punkt der Aufzeichnung? (lib/tracking.ts)
// Rohwerte springen: Zittern im Stand und am Weg, einzelne Ausreißer, alte Werte aus dem Zwischenspeicher (beim Zurückholen
// der App, Nachholen aus der iPhone-App). Jeder Sprung zählte früher als Strecke – aus 1,9 km wurden so 5,9 km (Nutzer 22.11.).
// Deshalb: veraltete und unmögliche Messungen verwerfen, Position glätten (einfacher Kalman-Filter, Genauigkeit = Messrauschen),
// im Stand (GPS-Tempo ≈ 0) erst ab der Genauigkeit einen neuen Punkt.
import { distance } from './geo';
import { isFoot, isHike, type Sport } from './sport';

/** Messungen, die ungenauer sind, zählen nicht für Strecke und Höhenmeter. */
export const MAX_TRACK_ACCURACY = 50;
/** Schneller als das (m/s, ≈ 250 km/h) ist ein Ausreißer – auch im Auto. */
const MAX_SPEED = 70;
/** Unter diesem GPS-Tempo (m/s) gilt man als stehend. */
const STILL = 0.4;
/** Im Stand erst ab so viel (m) bzw. 2 × Genauigkeit einen neuen Punkt (Nutzer 15.12.: Zickzack im Hinterhof – GPS sprang zwischen Häusern 20–40 m). */
const STAND_HOLD = 25;
/**
 * Grobe Messung (≥ so viel m Genauigkeit): neuer Punkt erst ab 1,5 × Genauigkeit (Nutzer 20.12., Vergleich mit Strava: 13 min im Wald
 * gestanden, Messungen ± 28 m zogen die Spur 30–60 m hin und her – dunkle Linie „abseits“). Was im eigenen Fehlerkreis bleibt, beweist keine Bewegung.
 * Nur ohne klares GPS-Tempo (< `COARSE_GO` m/s oder keins) – beim Gehen mit Doppler-Tempo wie bisher (Labor σ 25 sonst schlechter).
 */
const COARSE = 20;
const COARSE_GO = 0.8;

/**
 * Zustand des Glättungsfilters: geglättete Position, Unsicherheit Position (m²), Zeit der letzten Messung; dazu Geschwindigkeit
 * (`ve`/`vn` m/s Ost/Nord) mit Unsicherheiten `pv` (m²/s) und `vv` (m²/s²). Ältere gespeicherte Stände ohne Geschwindigkeit gehen weiter.
 */
export type Kf = { lat: number; lng: number; v: number; t: number; ve?: number; vn?: number; pv?: number; vv?: number };

/** `heading` (°, GPS-Richtung) mit `speed` = Doppler-Geschwindigkeit des Handys – folgt damit ohne Verzug. */
export type Fix = { lat: number; lng: number; time: number; accuracy: number | null; speed?: number | null; heading?: number | null };

const still = (speed?: number | null) => speed != null && speed >= 0 && speed < STILL;

/** Wie schnell sich die Position ändern darf (m/s) – höher = folgt schneller, glättet weniger. Im Stand fast gar nicht. */
export const filterSpeed = (sport: Sport, gpsSpeed?: number | null) =>
  still(gpsSpeed) ? 0.3 : Math.max(isHike(sport) || sport === 'schneeschuh' ? 2.5 : isFoot(sport) ? 4 : 6, gpsSpeed ?? 0);

/** Wie stark sich das Tempo ändern darf (m/s²) – Losgehen, Abbiegen, Umdrehen (nur mit Doppler). */
const accelOf = (sport: Sport) => (isHike(sport) || sport === 'schneeschuh' ? 0.3 : isFoot(sport) ? 0.5 : 1);
/** Ungenauigkeit der Doppler-Geschwindigkeit je Achse (m/s). */
const DOPPLER = 0.5;
const KY = 111320;

export type Step = {
  kf: Kf;
  /** neuer Punkt der Aufzeichnung (geglättet) oder null = noch zu nah am letzten */
  at: { lat: number; lng: number } | null;
  /** Abstand zum letzten Punkt (m) */
  moved: number;
};

/** Gültige Doppler-Geschwindigkeit (m/s Ost/Nord) – nur mit Richtung und nicht im Stand. */
function doppler(fix: Fix): [number, number] | null {
  if (fix.speed == null || still(fix.speed) || fix.heading == null || !Number.isFinite(fix.heading) || fix.heading < 0) return null;
  const h = (fix.heading * Math.PI) / 180;
  return [fix.speed * Math.sin(h), fix.speed * Math.cos(h)];
}

/**
 * Kalman-Filter (Nutzer 14.12., Vergleich mit Strava: Spur lag ~10 s hinter der Wahrheit). Nur mit der Position zieht er jeder Messung
 * hinterher (Verzug ≈ Genauigkeit / `filterSpeed`, bei 20 m ~6 s). Meldet das Handy Tempo + Richtung (Doppler), rechnet er die Position
 * damit voraus → kein Verzug. Ohne Doppler wie bisher nur Position: Tempo aus verrauschten Positionen folgt dem langsam wandernden
 * GPS-Fehler (Labor: Strecke und Höhenmeter roh deutlich zu groß).
 */
function filter(prev: Kf, fix: Fix, sport: Sport, acc: number): Kf {
  const dt = Math.max(0, (fix.time - prev.t) / 1000);
  const kx = KY * Math.cos((prev.lat * Math.PI) / 180);
  const dop = doppler(fix);
  let ve = 0, vn = 0, pp = prev.v, pv = 0, vv = 0;
  if (dop && prev.ve != null && prev.vn != null) {
    ve = prev.ve; vn = prev.vn; pv = prev.pv ?? 0; vv = prev.vv ?? 1;
    const q = accelOf(sport) ** 2;
    pp += 2 * dt * pv + dt * dt * vv + (q * dt ** 3) / 3;
    pv += dt * vv + (q * dt * dt) / 2;
    vv += q * dt;
  } else if (dop) {
    // erstes Doppler-Tempo: übernehmen
    [ve, vn] = dop; vv = DOPPLER * DOPPLER;
    pp += dt * filterSpeed(sport, fix.speed) ** 2;
  } else pp += dt * filterSpeed(sport, fix.speed) ** 2;
  let x = ve * dt, y = vn * dt; // Ost/Nord in m ab der alten Position
  // Positionsmessung
  const S = pp + acc * acc, k1 = pp / S, k2 = pv / S;
  const dx = (fix.lng - prev.lng) * kx - x, dy = (fix.lat - prev.lat) * KY - y;
  x += k1 * dx; y += k1 * dy;
  ve += k2 * dx; vn += k2 * dy;
  vv -= k2 * pv; pp *= 1 - k1; pv *= 1 - k1;
  // Doppler-Geschwindigkeit
  if (dop) {
    const Sv = vv + DOPPLER * DOPPLER, j1 = pv / Sv, j2 = vv / Sv;
    x += j1 * (dop[0] - ve); y += j1 * (dop[1] - vn);
    ve += j2 * (dop[0] - ve); vn += j2 * (dop[1] - vn);
    pp -= j1 * pv; pv *= 1 - j2; vv *= 1 - j2;
  }
  const next: Kf = { lat: prev.lat + y / KY, lng: prev.lng + x / kx, v: pp, t: fix.time };
  return dop ? { ...next, ve, vn, pv, vv } : next;
}

/**
 * Nächster Schritt. null = Messung verwerfen (veraltet, zu ungenau, Ausreißer); Filter bleibt dann, wie er ist.
 * `last` = letzter gespeicherter Punkt, `fresh` = nach dem Fortsetzen neu beginnen.
 */
export function trackStep(kf: Kf | undefined, last: { lat: number; lng: number; time: number } | undefined, fix: Fix, sport: Sport, fresh = false): Step | null {
  // alt oder doppelt (Zwischenspeicher, Nachholen, zwei Standort-Abos) – sonst springt der Weg zurück und wieder vor
  if (last && fix.time <= last.time) return null;
  if (kf && fix.time <= kf.t) return null;
  const acc = Math.max(3, fix.accuracy ?? 10);
  if (fix.accuracy != null && fix.accuracy > MAX_TRACK_ACCURACY) return null;
  let prev = fresh ? undefined : kf;
  if (prev) {
    const dt = (fix.time - prev.t) / 1000;
    if (dt < 60 && distance(prev, fix) > MAX_SPEED * dt + 2 * acc) return null;
    // lange Lücke (Bildschirm aus): altes Tempo gilt nicht mehr
    if (dt > 30) prev = { lat: prev.lat, lng: prev.lng, v: prev.v, t: prev.t };
  }
  const next: Kf = prev ? filter(prev, fix, sport, acc) : { lat: fix.lat, lng: fix.lng, v: acc * acc, t: fix.time };
  const at = { lat: next.lat, lng: next.lng };
  if (!last || fresh) return { kf: next, at, moved: 0 };
  const moved = distance(last, at);
  const need = Math.max(3, acc * 0.7, acc >= COARSE && !(fix.speed != null && fix.speed >= COARSE_GO) ? 1.5 * acc : 0, still(fix.speed) ? Math.max(STAND_HOLD, 2 * acc) : 0);
  return { kf: next, at: moved >= need ? at : null, moved };
}

/** Bewegungssensor: Streuung (m/s²) der Beschleunigung, unter der das Handy als ruhend gilt (Gehen ≈ 1–3, Rad am Lenker ≥ 0,3). */
const STILL_SHAKE = 0.18;

/**
 * Steht man? Aus den Beträgen der Beschleunigung (inkl. Schwerkraft) der letzten Sekunden – Drehen des Handys ändert den Betrag nicht.
 * null = zu wenig Werte (kein Sensor, keine Freigabe).
 */
export function stillFromMotion(values: number[]): boolean | null {
  if (values.length < 20) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
  return sd < STILL_SHAKE;
}

/** GPS-Tempo für den Filter: fehlt es oder ist es klein und der Bewegungssensor meldet Ruhe → 0 (stehen). */
export function speedForFilter(gps: number | null | undefined, motionStill: boolean | null): number | null {
  const v = gps != null && Number.isFinite(gps) && gps >= 0 ? gps : null;
  if (motionStill === true && (v == null || v < 1)) return 0;
  return v;
}
