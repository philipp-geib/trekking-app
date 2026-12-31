// Auf einem anderen Weg als der Tour (lib/leaveWay), weitergerechnet ohne Wege aus den Kacheln: so zählt die Hülle bei gesperrtem Handy (ios-shell/src/guide.ts),
// was die Seite zuletzt wusste. Endet immer, auch bei ungenauem GPS: bis App 28/24 konnte die Tour danach für den Rest der Fahrt schweigen (30.12.). Rein, mit Test.
import { matchRoute, type LatLng } from './geo';
import { BACK_AT, offAt } from './rejoin';

export type Blind = {
  /** Tour verlassen bei (m) */
  on: number;
  /** Weg voraus führt dort wieder auf sie (m), null = umdrehen; `path` = dieser Weg, fehlt = unbekannt (Seiten bis 30.12.) */
  to: number | null;
  path?: { points: LatLng[]; cumulative: number[] };
  /** Weg voraus nicht genommen (wie `Leave.lost`) */
  lost?: boolean;
  /** klar neben der Tour gewesen */
  out?: boolean;
  /** Punkte wieder auf ihr bzw. neben dem Weg voraus */
  k?: number;
  miss?: number;
  /** seit dort (m) nur knapp daneben, obwohl „auf einem anderen Weg“ */
  beside?: number;
};

/** so nah (m) am Weg voraus gilt man als auf ihm */
const ON = 8;
/** Punkte auf der Tour, bis sie wieder gilt; war man nie klar neben ihr (paralleler Weg), mehr – wie `BACK` und `BESIDE_N` in lib/leaveWay */
const BACK = 2, BESIDE = 5;
/** … und so weit (m) knapp neben ihr her (Radweg neben der Straße, GPS im Wald): lieber wieder ansagen als für den Rest schweigen */
const ALONG = 100;

/** Ein Standort-Punkt; `off`/`along` = Abstand/Stelle der Navigation. null = wieder auf der Tour */
export function blindStep(b: Blind, fix: LatLng & { accuracy?: number | null }, along: number, off: number): Blind | null {
  const out = b.out || off > BACK_AT + 5, ahead = b.to != null && along < b.to - BACK_AT;
  const s: Blind = { ...b, out }, near = offAt(fix.accuracy);
  if (ahead && b.path) {
    const d = matchRoute(fix, b.path.points, b.path.cumulative)?.distance ?? Infinity;
    if (d <= ON || (d <= off && d <= near)) return { ...s, k: 0, miss: 0 };
    // anders gegangen als vorgeschlagen → ab jetzt wie ohne Weg voraus („Umdrehen“)
    if (d > near && off > BACK_AT) return (s.miss ?? 0) + 1 >= BACK ? { on: s.on, to: null, lost: true, out } : { ...s, miss: (s.miss ?? 0) + 1 };
  } else if (ahead && !out && !(off <= ON && along <= b.on + 10)) return { ...s, k: 0 };
  if (off > BACK_AT) {
    if (ahead || off > near) return { ...s, k: 0, beside: undefined };
    const beside = Math.min(s.beside ?? along, along);
    return along - beside >= ALONG ? null : { ...s, beside };
  }
  const k = (s.k ?? 0) + 1;
  return k >= (out || (b.to != null && !ahead) ? BACK : BESIDE) ? null : { ...s, k };
}
