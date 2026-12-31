// Tour verlassen (Nutzer 27.12.: „Tour verlassen Ansage, umkehren, oder dann später Tour neu berechnet. Nicht nur ansagst auch anzeigt“):
//   1. verlassen → „Umdrehen“ + Abstand zurück; 2. umgedreht/näher gekommen → bleibt so, bis man zurück ist; 3. weitergegangen → erst dann neu berechnen.
// Läuft je Standort-Punkt mit (lib/tracking), Stand steht in der Sitzung (`tour.turn`, übersteht Neuladen); hooks/useRejoin rechnet nur bei `go`.
// Die Hülle (ios-shell/src/guide.ts) rechnet gesperrt mit derselben Regel. Rein, mit Test.
import { distance, type LatLng } from './geo';
import { BACK_AT, offAt } from './rejoin';

export type TurnBack = {
  /** gilt für diese Linie */
  id: string;
  len: number;
  /** new = noch nie auf der Tour (kein „Umdrehen“: es gibt kein Zurück), on = auf der Tour, turn = „Umdrehen“, go = neu berechnen */
  phase: 'new' | 'on' | 'turn' | 'go';
  /** abseits seit (ms), noch nicht bestätigt */
  out?: number;
  /** „Umdrehen“ kam bei dieser Abweichung */
  told?: boolean;
  /** letzte Stelle auf der Tour */
  exit?: LatLng;
  /** letzter gezählter Punkt: Stelle + Abstand zur Tour */
  at?: LatLng & { off: number };
  /** weitergegangen seit „Umdrehen“ (m), Zurückgehen zieht ab */
  gone?: number;
  /** weit genug weitergegangen seit (ms) */
  far?: number;
  /** zuletzt näher gekommen bzw. „Umdrehen“ gezeigt (ms) */
  near?: number;
};
type Line = { id: string; length: number };
/** was hier von lib/leaveWay `Leave` zählt (die Hülle hat nur lib/leaveBlind) */
type Left = { left?: boolean; ahead?: unknown; lost?: boolean };
type Fix = LatLng & { accuracy?: number | null; time: number };

/** so weit (m) zusätzlich weitergegangen = will nicht umdrehen */
export const goneLimit = (foot: boolean) => (foot ? 40 : 100);
/** … wenn feststeht, dass man auf einem anderen Weg ist (lib/leaveWay, Nutzer 29.12.: „früher“) */
export const goneSure = (foot: boolean) => (foot ? 25 : 60);
/** abseits erst nach so vielen ms am Stück: ein einzelner GPS-Ausreißer zählt nie */
const SURE = 3000;
/** … bei grobem GPS bzw. ohne „Umdrehen“ (Start abseits, direkter Weg, Rast) wie bisher */
const WAIT = 8000;
const GOOD = 50;
/**
 * Zeitgrenze (ms): so lange nicht näher gekommen → neu berechnen, auch ohne weiterzugehen. Umdrehen und die ersten Meter zurück dauern keine Minute;
 * wer dann noch steht (Karte lesen, Einkehr) oder im Kreis geht, hat mehr vom fertigen Weg als vom Pfeil. Kürzer käme er beim Warten an der Ampel.
 */
export const STAND = 60000;

/** Stand für genau diese Linie, sonst null */
export const turnOn = (t: TurnBack | undefined, r: Line | null | undefined): TurnBack | null => (t && r && t.id === r.id && Math.abs(t.len - r.length) < 1 ? t : null);

/** Schluss mit „Umdrehen“ → neu berechnen. Nur noch knapp daneben (Parallelweg, GPS): still zurück zur Führung, `told` weg. */
const giveUp = (t: TurnBack, off: number, limit: number): TurnBack => ({ id: t.id, len: t.len, phase: 'go', ...(off > limit ? { told: t.told } : {}) });
/** Von Hand („Zurück zur Tour“, „Direkt zum Ziel“) bzw. Zeitgrenze ohne neue Messung */
export const turnGo = (t: TurnBack, off: number, accuracy?: number | null): TurnBack => (t.phase === 'turn' ? giveUp(t, off, offAt(accuracy)) : t);
/** ms bis zur Zeitgrenze; `near` = TurnBack.near */
export const turnLeft = (near: number, now: number) => Math.max(0, near + STAND - now);

/**
 * Ein Standort-Punkt; `off` = Abstand zur Tour (m), `allow` = „Umdrehen“ möglich (nicht: Weg zum Start, direkter Weg, Weg um eine Sperre/zurück läuft, Rast).
 * `left` = auf einem anderen Weg unterwegs (lib/leaveWay): dann ist man auch dicht neben der Tour nicht zurück.
 * `hold` = noch unklar, auf welchem Weg man ist: nicht auslösen, alles andere läuft weiter. `same` = laut Wegen auf der Tour bzw. in derselben Straße.
 * `event`: turn = gerade verlassen, back = nach „Umdrehen“ wieder auf der Tour.
 */
export function turnStep(was: TurnBack | undefined, line: Line, fix: Fix, off: number | undefined, o: { foot: boolean; allow: () => boolean; left?: boolean; hold?: boolean; same?: boolean }): { state: TurnBack; event?: 'turn' | 'back' } {
  const t: TurnBack = turnOn(was, line) ?? { id: line.id, len: line.length, phase: 'new' };
  if (off == null) return { state: t };
  const limit = offAt(fix.accuracy), good = fix.accuracy == null || fix.accuracy <= GOOD;
  const here = { lat: fix.lat, lng: fix.lng };
  const on = (): TurnBack => ({ id: t.id, len: t.len, phase: 'on', exit: here });

  if (t.phase === 'go') return off <= BACK_AT && !o.left ? { state: on(), ...(t.told ? { event: 'back' as const } : {}) } : { state: t };

  if (t.phase === 'turn') {
    // zurück: innerhalb der GPS-Genauigkeit (15–30 m), sonst bliebe der Hinweis bei grobem GPS auf dem Weg stehen
    if (off <= (o.same ? limit : limit / 2) && !o.left) return { state: on(), event: 'back' };
    if (!o.allow()) return { state: giveUp(t, off, limit) };
    let { gone = 0, far, at = { ...here, off }, near = fix.time } = t;
    if (good) {
      const d = distance(at, here);
      if (d >= Math.max(10, fix.accuracy ?? 10)) {
        // näher an der Tour oder an der Stelle, an der man sie verlassen hat (Rückweg um die Ecke) = kehrt um
        const closer = Math.max(at.off - off, t.exit ? distance(at, t.exit) - distance(here, t.exit) : 0) >= 0.3 * d;
        gone = Math.max(0, gone + (closer ? -d : d));
        if (closer) near = fix.time;
        at = { ...here, off };
      }
      // Ausreißer: springt die nächste Messung zurück, zieht sie ihre Meter wieder ab
      far = gone >= (o.left ? goneSure : goneLimit)(o.foot) ? far ?? fix.time : undefined;
    }
    if ((far != null && fix.time - far >= SURE) || fix.time - near >= STAND) return { state: giveUp(t, off, limit) };
    return { state: { ...t, gone, far, at, near } };
  }

  // new | on
  if (off <= limit) return { state: on() };
  if (o.hold && t.phase === 'on') return { state: { ...t, out: undefined } };
  const out = t.out ?? fix.time, ms = fix.time - out;
  if (t.phase === 'on' && o.allow()) {
    if (ms >= (good ? SURE : WAIT)) {
      // nach einer Lücke (Bildschirm war aus) längst weiter weg: Umdrehen käme zu spät
      if (off > limit + goneLimit(o.foot)) return { state: giveUp(t, 0, limit) };
      return { state: { id: t.id, len: t.len, phase: 'turn', told: true, exit: t.exit, at: { ...here, off }, gone: 0, near: fix.time }, event: 'turn' };
    }
  } else if (ms >= WAIT) return { state: giveUp(t, 0, limit) };
  return { state: { ...t, out } };
}

/**
 * Nach dem Einrasten: auf einem anderen Weg als der Tour (lib/leaveWay). Führt er gleich wieder auf sie → still dorthin (`go`, die Karte zeigt `leave.ahead`),
 * sonst sofort „Umdrehen“. Wo es das nicht gibt (direkter Weg „Zu …“) → gleich neu berechnen.
 */
export function turnLeave(was: TurnBack | undefined, line: Line, leave: Left | null, fix: Fix, off: number, allow: () => boolean): { state: TurnBack; event?: 'turn' } | null {
  const t = turnOn(was, line);
  if (!t || !leave?.left || t.phase === 'new') return null;
  if (leave.ahead) return t.phase === 'go' ? null : { state: { id: t.id, len: t.len, phase: 'go', told: t.told } };
  if (t.phase === 'turn' || (t.phase === 'go' && (t.told || !leave.lost))) return null;
  if (!allow()) return t.phase === 'go' ? null : { state: { id: t.id, len: t.len, phase: 'go' } };
  return { state: { id: t.id, len: t.len, phase: 'turn', told: true, exit: t.exit, at: { lat: fix.lat, lng: fix.lng, off }, gone: 0, near: fix.time }, event: 'turn' };
}
