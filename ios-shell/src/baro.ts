// Barometer für Höhenmeter wie Strava (Nutzer 3.12.: „Höhenmeter mit dem Barometer“): Luftdruck ändert sich um ~0,12 hPa je Meter –
// Höhenunterschiede auf ~1 m genau, auch im Wald (GPS-Höhe streut 10–30 m, Höhenmodell liest neben dem Weg die Hanghöhe).
// Läuft nur während einer Tour; jeder Standort bekommt den letzten Wert (`coords.pressure`, hPa), die Seite rechnet nach dem Beenden.
import { Barometer } from 'expo-sensors';

let sub: { remove: () => void } | null = null;
let last: { hPa: number; at: number } | null = null;

/** An (Tour beginnt) – fragt auf dem iPhone einmal nach „Bewegung & Fitness“. Ohne Sensor/Freigabe: nichts. */
export async function startBaro(): Promise<void> {
  if (sub) return;
  try {
    if (!(await Barometer.isAvailableAsync())) return;
    const p = await Barometer.requestPermissionsAsync().catch(() => null);
    if (p && !p.granted) return;
    Barometer.setUpdateInterval(1000);
    sub = Barometer.addListener((m) => {
      if (Number.isFinite(m.pressure) && m.pressure > 300 && m.pressure < 1100) last = { hPa: m.pressure, at: Date.now() };
    });
  } catch {
    sub = null;
  }
}

export function stopBaro() {
  sub?.remove();
  sub = null;
  last = null;
}

/** Luftdruck (hPa) zur Messung, wenn höchstens 10 s alt. */
export function pressureAt(time: number): number | null {
  return last && Math.abs(time - last.at) <= 10_000 ? Math.round(last.hPa * 100) / 100 : null;
}
