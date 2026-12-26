// Zeit in Bewegung für ein Stück der Aufzeichnung – gemeinsam für tourStats (ganze Tour) und kmVoice (laufend, auch in der App-Hülle bei
// gesperrtem Bildschirm). Nur geo als Abhängigkeit (die Hülle bindet die Datei direkt ein).
import { distance } from './geo';

/**
 * Wie Strava (Nutzer 3.12.: „genauso wie Strava“): Pause = länger als 15 s langsamer als die Schwelle der Sportart (`restSpeed`);
 * kürzer (Ampel, kurz stehen) zählt als Bewegung. Vorher: ab 5 s unter ⅓ des eigenen Tempos (Nutzer 21.11./27.11.).
 */
export const PAUSE_GAP = 15_000;
/**
 * Auto-Pause live (Nutzer 16.12., wie Strava „Auto-pausiert“): Punkte kommen erst ab 3 m Bewegung – seit `pauseGap` kein neuer Punkt =
 * man steht, die Bewegungszeit steht bereits (`liveMoving`). Anzeige erklärt das nur; Weiterlaufen hebt es mit dem nächsten Punkt auf.
 */
export const autoPaused = (last: number | null | undefined, now: number, sport?: string) => last != null && now - last > pauseGap(sport);
/** Sportarten im Gehtempo: Punkte kommen erst alle ~8 m, unter 1,9 km/h also seltener als alle 15 s */
const WALK = ['wandern', 'bergwandern', 'klettersteig', 'schneeschuh', 'skitour'];
/** So lange ohne Punkt bis zur Auto-Pause unterwegs (Nutzer 25.12.: zu Fuß 30 statt 15 s – langsames Gehen galt als Pause); Laufen und Rad 15 s.
 *  Nur die laufende Anzeige: beim nächsten Punkt rechnet `movingStep` wie bisher (ab 15 s unter der Schwelle), Bewegungszeit und Schnitt bleiben gleich. */
export const pauseGap = (sport?: string) => (sport && WALK.includes(sport) ? 30_000 : PAUSE_GAP);
/** Ab diesem GPS-Tempo (m/s) fährt/geht man sicher – darunter meldet GPS auch im Stand etwas. */
const SURE_GO = 0.8;
/** Meldet das Handy klar Tempo? Gilt auch bei Messungen, die für einen Punkt zu ungenau sind (Nutzer 24.12.: beim Radfahren stand die Figur). */
export const surelyMoving = (speed: number | null | undefined, sport?: string) => speed != null && speed >= Math.max(SURE_GO, restSpeed(sport));
/** Zuletzt in Bewegung: letzter Punkt oder später gemeldetes Tempo (`moveAt`). */
export const lastMove = (point: number | null | undefined, moveAt?: number) => (point == null ? null : Math.max(point, moveAt ?? 0));
/** Langsamstes Tempo, das noch als Bewegung zählt (m/s, ≈ 0,9 km/h). */
export const MIN_SPEED = 0.25;
/** Tempo über einem GPS-Sprung zählt nicht als Bezug (m/s). */
const MAX_REF = 30;

type P = { lat: number; lng: number; time: number; seg?: boolean };

/**
 * Langsamer als das (m/s) = steht. Laufen wie Strava: langsamer als 30 min/Meile (0,89 m/s). Strava nennt sonst keine Werte –
 * Wandern/Bergsport 0,3 (≈ 1 km/h, steil bergauf bleibt Bewegung), Rad 0,9, sonst 0,5. Sportart als Text (die Hülle bindet die Datei ohne sport.ts ein).
 */
export function restSpeed(sport?: string): number {
  if (sport === 'laufen') return 0.89;
  if (sport === 'rad' || sport === 'mtb' || sport === 'rennrad') return 0.9;
  if (sport && WALK.includes(sport)) return 0.3;
  return 0.5;
}

/** Bezugstempo = gleitender Schnitt über etwa so lange (ms). Früher nur das letzte Stück → GPS-Zittern (Wald, 10–20 m Genauigkeit)
 * hob den Bezug, das nächste normale Stück galt als „halb so schnell“ = Pause → Bewegungszeit 10–20 % zu kurz, Ø zu hoch (Nutzer 27.11.: 5,7 statt ~4,9 km/h). */
const REF_WINDOW = 30_000;

/**
 * Bewegungszeit (ms) von a nach b. Länger als `PAUSE_GAP` unter der Schwelle (`restSpeed`) = Pause: dann zählt nur die Zeit, die man für
 * das Stück mit dem eigenen Tempo (`ref`, gleitender Schnitt) gebraucht hätte – Punkte kommen nur alle paar Meter, ein langes Stück kann
 * halb gelaufen, halb gestanden sein. `slow` = Stück gehört zu einer längeren langsamen Phase (tourStats sieht sie im Ganzen).
 * Gibt den neuen Bezug mit zurück.
 */
export function movingStep(a: P, b: P, ref: number, sport?: string, slow?: boolean): { ms: number; ref: number } {
  const dt = b.time - a.time;
  if (b.seg || dt <= 0) return { ms: 0, ref };
  const d = distance(a, b);
  const v = d / (dt / 1000);
  // am Anfang (Bezug noch Mindesttempo) gleich das erste Tempo nehmen
  const mix = () => (v > MAX_REF ? ref : Math.max(MIN_SPEED, ref <= MIN_SPEED ? v : ref + (v - ref) * Math.min(1, dt / REF_WINDOW)));
  const rest = restSpeed(sport);
  if (v >= rest || (dt <= PAUSE_GAP && !slow)) return { ms: dt, ref: mix() };
  return { ms: Math.min(dt, (d / Math.max(ref, rest)) * 1000), ref };
}
