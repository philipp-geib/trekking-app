// Falsche Richtung (Nutzer 30.11.: zurückgegangen – Abbiege-Hinweis zeigte links/rechts in Tour-Richtung, die jetzt hinter einem liegt).
// Wie Wahoo/Karoo „Wrong way“: auf der Tour ein gutes Stück entgegen der Tour-Richtung → Hinweis „Umdrehen“, bis man wieder vorwärts geht.
// Stelle = Stelle der Navigation bzw. der AR (geht seit 30.11. auch zurück).

export type WrongWay = {
  /** weiteste Stelle seit dem letzten Vorwärtsgehen (m) */
  peak: number;
  /** kleinste Stelle, seit man falsch geht (m) */
  low: number;
  on: boolean;
};

/** zu Fuß ab 30 m zurück, mit dem Rad ab 80 m; wieder vorwärts: 15 m bzw. 40 m */
export const wrongLimits = (bike: boolean) => (bike ? { back: 80, fwd: 40 } : { back: 30, fwd: 15 });

/** Neue Stelle; `onRoute` = auf der Tour (abseits führt der Rückweg, nicht dieser Hinweis). */
export function wrongWayStep(prev: WrongWay | null, along: number, onRoute: boolean, bike: boolean): WrongWay {
  const lim = wrongLimits(bike);
  if (!prev || !onRoute) return { peak: along, low: along, on: false };
  if (prev.on) {
    const low = Math.min(prev.low, along);
    // wieder vorwärts: Hinweis weg, ab hier neu zählen
    if (along - low >= lim.fwd) return { peak: along, low: along, on: false };
    return { ...prev, low };
  }
  const peak = Math.max(prev.peak, along);
  if (peak - along >= lim.back) return { peak, low: along, on: true };
  return { peak, low: along, on: false };
}
