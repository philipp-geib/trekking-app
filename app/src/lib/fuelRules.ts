// Trinken und Essen für eine Einheit oder Tour (Nutzer 22.12.): eine Zeile „Mitnehmen: etwa 2 Flaschen (1,5 l) · 3 Riegel“.
// Rein rechnen, ohne React/Netz. Bewusst grob („etwa“), in Dingen statt Gramm, keine Einstellungen, nichts Medizinisches.
//
// Richtwerte:
// - Trinken: ACSM Position Stand „Exercise and Fluid Replacement“ (Sawka et al., Med Sci Sports Exerc 2007): je nach Schweißverlust
//   etwa 0,4–0,8 l je Stunde, mehr bei Hitze und hoher Intensität, weniger bei Kühle und lockerem Tempo; kurze Belastungen brauchen
//   unterwegs nichts. → locker/kühl 0,35 · normal 0,5 · hart oder ab 25 °C 0,75 l/h; unter 45 min nichts.
// - Essen: Burke, Hawley, Wong, Jeukendrup „Carbohydrates for training and competition“ (J Sports Sci 2011, Grundlage der IOC-Empfehlung;
//   online geprüft 22.12.: 30–60 g Kohlenhydrate je Stunde bei längerer Belastung, über 2,5 h bis 90 g/h – das nur mit gemischten Zuckern);
//   ebenso ACSM/AND/DC „Nutrition and Athletic Performance“ (Thomas et al., 2016, dort 30–90 g/h). → locker 30 · mittel 45, über 2,5 h 60 ·
//   hart 60, über 2,5 h 90 g/h (Berater 22.12.: vorher 75 g/h schon bei mittel = 7 Riegel für 4 h). Ein Riegel ≈ 30 g, das Pulver zählt mit,
//   Riegel decken nur den Rest und höchstens 5 – reicht das nicht: „unterwegs etwas kaufen“.
// - Wasser oder Pulver (Nutzer 22.12., Quelle laut Auftrag: DGE-Positionspapier „Flüssigkeitsmanagement im Sport“, Ernährungs Umschau 3/2019 –
//   bis etwa 90 min reicht Wasser, darüber ein Getränk mit Kohlenhydraten und etwas Natrium): unter 90 min nur Wasser, nichts zu essen.
//   Ab 90 min auf dem Rad eine Flasche mit Pulver, der Rest Wasser; mit nur einer Flasche Pulver erst ab mittlerer Anstrengung. Eine
//   Pulver-Flasche ≈ 30 g Kohlenhydrate → ein Riegel weniger, ab 90 min aber immer mindestens einer. Zu Fuß Brotzeit, beim Wandern nur
//   Wasser + Brotzeit. Keine Marke, „Pulver“ = Getränkepulver.
import { isBike, type Sport } from './sport';

export type FuelIn = {
  /** Dauer in Minuten */
  min: number;
  sport: Sport;
  /** Anstrengung 1–10 (effortRules), fehlt = mittel */
  effort?: number;
  /** Aufstieg in Metern */
  hm?: number;
  /** Lufttemperatur in °C – fehlt = mild */
  tempC?: number;
};
export type Fuel = {
  /** Wasser in Litern (auf halbe Liter, Rad: auf Flaschen à 0,75 l) – höchstens, was man trägt */
  litres: number;
  /** Rad: Flaschen à 0,75 l */
  bottles?: number;
  bars: number;
  /** Rad ab 90 min: eine der Flaschen mit Getränkepulver */
  powder: boolean;
  /** zu Fuß ab ~3 h: eine Brotzeit statt dreier Riegel */
  meal: boolean;
  /** Bedarf über dem, was man trägt → unterwegs nachfüllen */
  refill: boolean;
  /** mehr Essen nötig als 5 Riegel → unterwegs etwas kaufen */
  buy?: boolean;
  /** ab 25 °C: „Heute heiß, lieber mehr“ */
  hot: boolean;
};

export const BOTTLE = 0.75;
const BAR_G = 30;
const HOT = 25, COOL = 10;
const RUN: Sport[] = ['laufen'];
/** ab hier Essen und Pulver (min) */
export const FUEL_FROM = 90;
const POWDER_G = 30;
/** mehr Riegel trägt man nicht */
export const BARS_MAX = 5;

/** Liter je Stunde */
export function drinkRate(f: Pick<FuelIn, 'effort' | 'tempC' | 'hm' | 'min' | 'sport'>): number {
  const e = f.effort ?? 5;
  // viel Aufstieg je Stunde zählt wie eine Stufe härter
  const steep = !!f.hm && f.min > 0 && f.hm / (f.min / 60) >= (isBike(f.sport) ? 600 : 400);
  const hard = e >= 7 || steep;
  const hot = f.tempC != null && f.tempC >= HOT;
  const cool = f.tempC != null && f.tempC < COOL;
  if (hot && hard) return 0.8;
  if (hot || (hard && !cool)) return 0.75;
  if (hard) return 0.5;
  if (cool || e <= 3) return 0.35;
  return 0.5;
}

/** Gramm Kohlenhydrate für die ganze Dauer (die erste Stunde decken die eigenen Speicher) */
export function carbs(f: Pick<FuelIn, 'min' | 'effort'>): number {
  const e = f.effort ?? 5;
  if (f.min < FUEL_FROM) return 0;
  const long = f.min > 150;
  const perHour = e <= 3 ? 30 : e >= 7 ? (long ? 90 : 60) : long ? 60 : 45;
  return perHour * Math.max(0.5, f.min / 60 - 1);
}

/** Was man mitnimmt – null = nichts nötig (kurze Einheit) */
export function fuelOf(f: FuelIn): Fuel | null {
  if (!(f.min >= 45)) return null;
  const bike = isBike(f.sport);
  const need = drinkRate(f) * (f.min / 60);
  // tragbar: Rad zwei Flaschen, Laufen 1 l, sonst zu Fuß 2,5 l
  const cap = bike ? 2 * BOTTLE : RUN.includes(f.sport) ? 1 : 2.5;
  const unit = bike ? BOTTLE : 0.5;
  const rounded = Math.max(unit, Math.round(need / unit) * unit);
  const litres = Math.min(cap, rounded);
  const bottles = bike ? Math.round(litres / BOTTLE) : undefined;
  const long = f.min >= FUEL_FROM;
  const powder = bike && long && (bottles! >= 2 || (f.effort ?? 5) >= 5);
  const g = Math.max(0, carbs(f) - (powder ? POWDER_G : 0));
  const walk = !bike && !RUN.includes(f.sport);
  // zu Fuß (außer Laufen) ab 90 min Brotzeit; Wandern nur Wasser + Brotzeit, sonst (Trailrunning zählt als Laufen) Riegel
  const meal = walk && long;
  const bars = !long || walk ? 0 : Math.max(1, Math.round(g / BAR_G));
  return { litres, bottles, bars: Math.min(bars, BARS_MAX), powder, meal, refill: rounded > cap + 0.01, ...(bars > BARS_MAX ? { buy: true } : {}), hot: f.tempC != null && f.tempC >= HOT };
}

const l = (x: number) => String(x).replace('.', ',');

/** „etwa 1 Flasche Wasser · 1 mit Pulver · 2 Riegel“ – ohne „Mitnehmen:“ davor; `en` = englische Fassung (der Satz ist zusammengesetzt, das Wörterbuch träfe ihn nicht) */
export function fuelText(x: Fuel, en = false): string {
  const fl = (n: number) => (en ? `${n} ${n === 1 ? 'bottle' : 'bottles'}` : `${n} ${n === 1 ? 'Flasche' : 'Flaschen'}`);
  const W = en ? 'of water' : 'Wasser';
  const water = x.bottles == null ? (en ? `${x.litres} l ${W}` : `${l(x.litres)} l ${W}`) : !x.powder ? `${fl(x.bottles)} ${W}` : x.bottles === 1 ? (en ? '1 bottle with drink mix' : '1 Flasche mit Pulver') : `${fl(x.bottles - 1)} ${W} · ${en ? '1 with drink mix' : '1 mit Pulver'}`;
  const bar = x.bars ? (en ? `${x.bars} ${x.bars === 1 ? 'bar' : 'bars'}` : `${x.bars} Riegel`) : '';
  const food = x.meal ? `${en ? 'packed lunch' : 'Brotzeit'}${bar ? ` + ${bar}` : ''}` : bar;
  return `${en ? 'about' : 'etwa'} ${[water, food].filter(Boolean).join(' · ')}${x.refill && x.buy ? (en ? ', refill and buy food on the way' : ', unterwegs nachfüllen und etwas kaufen') : x.refill ? (en ? ', refill on the way' : ', unterwegs nachfüllen') : x.buy ? (en ? ', buy some food on the way' : ', unterwegs etwas kaufen') : ''}`;
}

/** Ansagen unterwegs, auf das verteilt, was man dabeihat (Minuten der Einheit): erstes Essen nach etwa 45 min, dann gleichmäßig, nie öfter als
 *  alle 30 min, nichts in den letzten 20 min. Trinken alle 25 min („wenn du Durst hast“). Unter 90 min nichts. */
export const DRINK_EVERY = 25;
export function eatTimes(min: number, x: Pick<Fuel, 'bars' | 'meal'> | null): number[] {
  if (!x || min < FUEL_FROM) return [];
  const first = 45, last = min - 20;
  if (last < first) return [];
  // Brotzeit: eine Pause je ~90 min
  const items = x.bars + (x.meal ? Math.max(1, Math.round(min / 90)) : 0);
  const n = Math.min(items, Math.floor((last - first) / 30) + 1);
  if (n <= 0) return [];
  if (n === 1) return [first];
  return Array.from({ length: n }, (_, i) => Math.round(first + (i * (last - first)) / (n - 1)));
}
