// Gelenk-Piktogramme für die Sportart-Animation in der Navigation (Seitenansicht, Blick nach rechts) und das Sportart-Icon
// (Standbild derselben Figur, `SportGlyph`). Reine Geometrie: Phase 0…1 eines Bewegungszyklus → SVG-Pfade in einem 56×46-Feld.
// Glieder sind sich verjüngende Formen (Oberschenkel dicker als Wade), Schuhe rollen ab (Ferse → Spitze),
// Ausrüstung (Rad, Ski, Stöcke, Helm/Mütze, Rucksack) in zweiter Farbe. Fernes Bein/Arm als eigene, blassere Ebene.
// Varianten vom Nutzer gewählt (21.11., Vorschau-Artifact A–E): Wandern mit Wald, Bergwandern über kniehohe Felsstufen vor
// Gipfeln, Klettersteig an der Platte (Helm, Gurt, Karabiner am Seil), Laufen Tempo, Rad mit Packtaschen in Landschaft,
// MTB Enduro bergauf, Rennrad Zeitfahrrad auf der Straße.
import type { Sport } from './sport';

/** Ein Pfad: gefüllt (fill) oder Linie (w = Strichbreite); gear = Ausrüstungsfarbe; far = ferne Ebene;
 *  cut = nahes Glied (Arm/Bein vorn): etwas dunkler gefärbt, damit es sich ohne Umriss vom Körper abhebt;
 *  fixed = Szene (nicht mit `tf` bewegen), bg = Hintergrund ohne Hang-Drehung, ic = nur im Icon, detail = nicht im Icon */
export type Shape = { d: string; fill?: boolean; w?: number; o?: number; gear?: boolean; far?: boolean; cut?: boolean; fixed?: boolean; bg?: boolean; ic?: boolean; detail?: boolean; /** im Icon dünner (Stock – Nutzer: dick sah er aus wie ein Bein) */ thin?: boolean };

export type Pose = { shapes: Shape[]; /** Drehung des Ganzen (Hang), Grad */ rot: number; /** SVG-Transform für alles außer `fixed` (MTB nickt über Steine) */ tf?: string };

export type Motion = 'walk' | 'mountain' | 'climb' | 'run' | 'bike' | 'mtb' | 'road' | 'ski' | 'skitour' | 'telemark' | 'snowshoe' | 'nordic';

export const MOTION: Record<Sport, Motion> = { wandern: 'walk', bergwandern: 'mountain', klettersteig: 'climb', laufen: 'run', rad: 'bike', mtb: 'mtb', rennrad: 'road', ski: 'ski', skitour: 'skitour', telemark: 'telemark', schneeschuh: 'snowshoe', langlauf: 'nordic' };

/** Dauer eines ganzen Zyklus (zwei Schritte bzw. eine Kurbelumdrehung) in ms – bewusst ruhig */
export const CYCLE: Record<Motion, number> = { walk: 1400, mountain: 1900, climb: 2400, run: 640, bike: 1300, mtb: 3000, road: 760, ski: 1800, skitour: 2000, telemark: 2200, snowshoe: 1500, nordic: 1500 };

/** Ruhepose, wenn nicht aufgezeichnet wird – zugleich das Standbild fürs Icon */
export const REST: Record<Motion, number> = { walk: 0.08, mountain: 0.08, climb: 0.22, run: 0.12, bike: 0.1, mtb: 0.1, road: 0.1, ski: 0, skitour: 0.1, telemark: 0, snowshoe: 0.08, nordic: 0.52 };

/** Icon-Ausschnitt je Bewegung [x, y, Kante] (gemessen per getBBox, scripts/sport-icons/measure.js) */
export const ICON_BOX: Record<Motion, [number, number, number]> = /*ICON_BOX*/ { walk: [4.5, 3.6, 40], mountain: [2, 1.2, 45.6], climb: [6.6, -1.2, 46.9], run: [9, 6.2, 36.6], bike: [9.4, 4.8, 37.2], mtb: [3.1, 0.6, 48.5], road: [11.3, 10.3, 33.5], ski: [10.8, 7.8, 36.5], skitour: [9, 2.6, 49.6], telemark: [8.2, 6.2, 38.4], snowshoe: [5.8, 4.1, 40.1], nordic: [8.2, 4.9, 38.5] };

export const GROUND = 41;

type HeadWear = 'cap' | 'helmet' | 'skihelmet' | 'beanie' | 'band' | 'none' | 'brim' | 'climb' | 'aero' | 'visor';
/** Aussehen je Bewegung */
type Style = {
  hat: HeadWear;
  pack?: 'day' | 'big' | 'vest';
  slope?: number;
  lean?: number;
  half?: number;
  poleFwd?: number;
  scenes?: string[];
  /** Icon: Bodenlinie unter dem Hang */
  iconGround?: boolean;
  panniers?: boolean;
  tt?: boolean;
  disc?: boolean;
  trailSpeed?: number;
  turns?: number;
  /** Schneeschuhe unter den Schuhen, Fuß zusätzlich so viel höher heben */
  shoe?: boolean;
  step?: number;
};
const STYLE: Record<Motion, Style> = {
  walk: { hat: 'cap', pack: 'day', scenes: ['ridge', 'trees', 'grass'] },
  mountain: { hat: 'brim', pack: 'big' },
  climb: { hat: 'climb', pack: 'day' },
  run: { hat: 'none', lean: 13, half: 1.15, scenes: ['wind'] },
  bike: { hat: 'helmet', panniers: true, scenes: ['hills', 'trees'] },
  mtb: { hat: 'visor', pack: 'day', slope: -9, turns: 2, trailSpeed: 0.6, scenes: ['trees'], iconGround: true },
  road: { hat: 'aero', tt: true, disc: true, scenes: ['hills', 'road'] },
  ski: { hat: 'skihelmet' },
  skitour: { hat: 'beanie', pack: 'day' },
  telemark: { hat: 'beanie' },
  // Schneeschuh (Nutzer 25.11.): Mütze, Tagesrucksack, zwei Stöcke, hoher Schritt; Wald im Schnee, Spur hinter sich, Flocken fallen
  snowshoe: { hat: 'beanie', pack: 'day', lean: 18, half: 3.2, step: 1.5, shoe: true, poleFwd: 5.5, scenes: ['trees', 'snow', 'flakes'] },
  nordic: { hat: 'beanie', scenes: ['snowtrees', 'loipe', 'flakes'] },
};
let O: Style = STYLE.walk;
/** fortlaufende Zeit in Zyklen (Szenen laufen ohne Sprung weiter) */
let TC = 0;
/** Standbild fürs Icon (ein Stock statt zwei, Stock deutlich schräg) */
let ICON = false;

type P = { x: number; y: number };
const G = GROUND;
const TAU = Math.PI * 2;
const RAD = Math.PI / 180;

const smooth = (s: number) => s * s * (3 - 2 * s);
const clamp01 = (s: number) => Math.max(0, Math.min(1, s));
const frac = (s: number) => ((s % 1) + 1) % 1;
const mod = (a: number, m: number) => ((a % m) + m) % m;
const f = (n: number) => (Math.round(n * 100) / 100).toString();
const add = (a: P, x: number, y: number): P => ({ x: a.x + x, y: a.y + y });
/** Punkt in Richtung deg (0 = senkrecht nach unten, + = nach vorn/rechts, 180 = nach oben) */
const at = (o: P, len: number, deg: number): P => ({ x: o.x + len * Math.sin(deg * RAD), y: o.y + len * Math.cos(deg * RAD) });

/** Zwei-Glieder-Kette (Bein/Arm): Gelenk zwischen a und Endpunkt e; dir 1 = Knie nach vorn (rechts), -1 = nach hinten */
export function joint(a: P, e: P, l1: number, l2: number, dir: 1 | -1): P {
  const dx = e.x - a.x;
  const dy = e.y - a.y;
  const d = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, Math.hypot(dx, dy)));
  const base = Math.atan2(dy, dx);
  const k = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const ang = base - dir * k;
  return { x: a.x + l1 * Math.cos(ang), y: a.y + l1 * Math.sin(ang) };
}

/* Formen ---------------------------------------------------------------------------- */

/** Sich verjüngendes Glied von a (Radius r1) nach b (Radius r2), runde Enden */
export function seg(a: P, b: P, r1: number, r2: number): string {
  const th = Math.atan2(b.y - a.y, b.x - a.x);
  const pts: string[] = [];
  const N = 6;
  for (let i = 0; i <= N; i++) {
    const t = th - Math.PI / 2 + (Math.PI * i) / N;
    pts.push(`${f(b.x + r2 * Math.cos(t))} ${f(b.y + r2 * Math.sin(t))}`);
  }
  for (let i = 0; i <= N; i++) {
    const t = th + Math.PI / 2 + (Math.PI * i) / N;
    pts.push(`${f(a.x + r1 * Math.cos(t))} ${f(a.y + r1 * Math.sin(t))}`);
  }
  return `M${pts.join('L')}Z`;
}
const circle = (c: P, r: number) => `M${f(c.x - r)} ${f(c.y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
const ellipse = (c: P, rx: number, ry: number) => `M${f(c.x - rx)} ${f(c.y)}a${f(rx)} ${f(ry)} 0 1 0 ${f(2 * rx)} 0a${f(rx)} ${f(ry)} 0 1 0 ${f(-2 * rx)} 0Z`;
const path = (...p: P[]) => `M${p.map((q) => `${f(q.x)} ${f(q.y)}`).join('L')}`;

type Out = Shape[];
const body = (o: Out, d: string, far?: boolean, cut?: boolean) => o.push({ d, fill: true, far, cut });
const gearFill = (o: Out, d: string, far?: boolean, op?: number) => o.push({ d, fill: true, gear: true, far, o: op });
const gearLine = (o: Out, d: string, w: number, far?: boolean, op?: number) => o.push({ d, w, gear: true, far, o: op });
/** Szene: fest im Bild (dreht mit dem Hang); bg = Hintergrund ohne Drehung */
const scene = (o: Out, s: Shape) => o.push({ gear: true, fixed: true, ...s });

/* Körperteile -------------------------------------------------------------------------- */

const THIGH = 8.6;
const SHIN = 8.2;

/** Bein mit Schuh; pitch = Neigung des Schuhs in Grad (+ = Spitze nach unten) */
function leg(o: Out, hip: P, ankle: P, pitch: number, far: boolean, boot = false) {
  const knee = joint(hip, ankle, THIGH, SHIN, 1);
  body(o, seg(hip, knee, 1.75, 1.3), far, !far);
  body(o, seg(knee, ankle, 1.3, 0.85), far, !far);
  const dir = { x: Math.cos(pitch * RAD), y: Math.sin(pitch * RAD) };
  const down = { x: -dir.y, y: dir.x };
  const heel = add(ankle, -dir.x * 0.6 + down.x * 0.55, -dir.y * 0.6 + down.y * 0.55);
  const toe = add(ankle, dir.x * 2.5 + down.x * 0.7, dir.y * 2.5 + down.y * 0.7);
  gearFill(o, seg(heel, toe, boot ? 1.25 : 1.0, boot ? 1.0 : 0.75), far);
}

function arm(o: Out, shoulder: P, elbow: P, hand: P, far: boolean) {
  body(o, seg(shoulder, elbow, 1.2, 0.95), far, !far);
  body(o, seg(elbow, hand, 0.95, 0.75), far, !far);
  body(o, circle(hand, 0.95), far, !far);
}

function torso(o: Out, hip: P, shoulder: P) {
  body(o, seg(hip, shoulder, 1.85, 2.3));
}

function head(o: Out, shoulder: P, lean: number, wear: HeadWear) {
  const neck = at(shoulder, 1.6, 180 - lean * 0.7);
  const c = at(neck, 2.6, 180 - lean * 0.45);
  const r = 2.85;
  body(o, seg(shoulder, neck, 1.1, 1.0));
  body(o, circle(c, r));
  if (wear === 'cap') {
    // Schirmmütze: obere Kopfhälfte, Schirm nach vorn
    const y = c.y - 0.9;
    const half = Math.sqrt(r * r - 0.81) + 0.2;
    gearFill(o, `M${f(c.x - half)} ${f(y)}A${f(r + 0.2)} ${f(r + 0.2)} 0 0 1 ${f(c.x + half)} ${f(y)}L${f(c.x + half + 1.9)} ${f(y + 0.35)}Q${f(c.x + half + 2)} ${f(y + 0.75)} ${f(c.x + half + 1.5)} ${f(y + 0.75)}L${f(c.x - half)} ${f(y + 0.35)}Z`);
  } else if (wear === 'brim') {
    // Wanderhut: Krone + breite Krempe
    gearFill(o, `M${f(c.x - 2.2)} ${f(c.y - 0.9)}Q${f(c.x - 2.1)} ${f(c.y - r - 1.3)} ${f(c.x + 0.2)} ${f(c.y - r - 1.2)}Q${f(c.x + 2.3)} ${f(c.y - r - 1.2)} ${f(c.x + 2.3)} ${f(c.y - 0.9)}Z`);
    gearFill(o, seg(add(c, -4.3, -0.3), add(c, 4.5, -1.1), 0.55, 0.5));
  } else if (wear === 'helmet') {
    // Radhelm: flach, nach hinten spitz
    gearFill(o, `M${f(c.x - r - 1.1)} ${f(c.y + 0.1)}Q${f(c.x - r + 0.2)} ${f(c.y - r - 0.9)} ${f(c.x + 0.8)} ${f(c.y - r - 0.35)}Q${f(c.x + r + 0.7)} ${f(c.y - r + 0.3)} ${f(c.x + r + 0.55)} ${f(c.y - 0.4)}Q${f(c.x + 0.4)} ${f(c.y - 1.1)} ${f(c.x - r - 1.1)} ${f(c.y + 0.1)}Z`);
  } else if (wear === 'aero') {
    // Zeitfahrhelm: lange Spitze nach hinten, Visier vorn
    gearFill(o, `M${f(c.x - r - 4.2)} ${f(c.y + 0.6)}Q${f(c.x - r)} ${f(c.y - r - 1.2)} ${f(c.x + 1.2)} ${f(c.y - r - 0.4)}Q${f(c.x + r + 0.9)} ${f(c.y - r + 0.6)} ${f(c.x + r + 0.6)} ${f(c.y + 0.6)}L${f(c.x + 1)} ${f(c.y - 0.4)}Q${f(c.x - 2)} ${f(c.y - 0.6)} ${f(c.x - r - 4.2)} ${f(c.y + 0.6)}Z`);
    gearFill(o, seg(add(c, 1.4, 0.0), add(c, r + 0.6, 0.2), 0.75, 0.75));
  } else if (wear === 'visor') {
    // MTB-Helm mit Schirm
    gearFill(o, `M${f(c.x - r - 0.6)} ${f(c.y + 0.3)}Q${f(c.x - r + 0.2)} ${f(c.y - r - 0.8)} ${f(c.x + 0.6)} ${f(c.y - r - 0.5)}Q${f(c.x + r + 0.5)} ${f(c.y - r + 0.2)} ${f(c.x + r + 0.5)} ${f(c.y - 0.4)}L${f(c.x - r - 0.6)} ${f(c.y + 0.3)}Z`);
    gearFill(o, seg(add(c, r - 0.4, -1.1), add(c, r + 2.4, -0.2), 0.45, 0.35));
  } else if (wear === 'climb') {
    // Kletterhelm: runde Schale, Rand unten
    gearFill(o, `M${f(c.x - r - 0.55)} ${f(c.y + 0.2)}A${f(r + 0.55)} ${f(r + 0.55)} 0 0 1 ${f(c.x + r + 0.55)} ${f(c.y - 0.5)}Z`);
    gearFill(o, seg(add(c, -r - 0.5, 0.2), add(c, r + 0.6, -0.5), 0.4, 0.4));
  } else if (wear === 'skihelmet') {
    gearFill(o, `M${f(c.x - r - 0.5)} ${f(c.y + 0.9)}A${f(r + 0.5)} ${f(r + 0.5)} 0 0 1 ${f(c.x + r + 0.5)} ${f(c.y + 0.1)}L${f(c.x - r - 0.5)} ${f(c.y + 0.9)}Z`);
    gearFill(o, seg(add(c, 0.9, 0.15), add(c, r + 0.55, -0.05), 0.85, 0.85)); // Brille
  } else if (wear === 'band') {
    gearFill(o, seg(add(c, -r + 0.2, -0.35), add(c, r - 0.15, -0.85), 0.6, 0.55));
  } else if (wear === 'beanie') {
    gearFill(o, `M${f(c.x - r - 0.2)} ${f(c.y - 0.1)}A${f(r + 0.2)} ${f(r + 0.2)} 0 0 1 ${f(c.x + r + 0.2)} ${f(c.y - 0.5)}L${f(c.x - r - 0.2)} ${f(c.y - 0.1)}Z`);
    gearFill(o, circle(at(c, r + 0.9, 180 + 18), 0.95));
  }
}

/** Rucksack auf dem Rücken (Oberkörper zeigt nach 180 − lean) */
function pack(o: Out, hip: P, shoulder: P, lean: number) {
  const back = 270 - lean;
  const kind = O.pack;
  if (!kind) return;
  if (kind === 'day') {
    gearFill(o, seg(at(at(hip, 2.6, 180 - lean), 2.6, back), at(at(shoulder, 0.8, -lean), 2.7, back), 1.6, 1.9));
  } else if (kind === 'vest') {
    gearFill(o, seg(at(at(hip, 5.5, 180 - lean), 2.2, back), at(at(shoulder, 1.2, -lean), 2.3, back), 0.9, 1.1));
  } else {
    // Trekkingrucksack: höher als die Schulter, Isomatte oben quer
    const lo = at(at(hip, 1.6, 180 - lean), 3.0, back);
    const hi = at(at(shoulder, 2.6, 180 - lean), 3.1, back);
    gearFill(o, seg(lo, hi, 2.0, 2.3));
    gearFill(o, circle(at(hi, 2.3, 180 - lean), 1.55));
  }
}

const shadow = (o: Out, cx: number, rx: number) => scene(o, { d: ellipse({ x: cx, y: G + 0.4 }, rx, 1.05), fill: true, o: 0.1 });

/** Stock mit Teller kurz vor der Spitze */
function pole(o: Out, hand: P, tip: P, far: boolean) {
  o.push({ d: path(add(hand, 0, -1.2), tip), w: 0.85, gear: true, far, thin: true });
  const len = Math.hypot(tip.x - hand.x, tip.y - hand.y + 1.2) || 1;
  const ux = (tip.x - hand.x) / len;
  const uy = (tip.y - hand.y + 1.2) / len;
  if (ICON) return; // Icon: ohne Teller (wirkte klein wie ein Fuß)
  const b = add(tip, -ux * 1.3, -uy * 1.3);
  o.push({ d: path(add(b, -uy * 1.1, ux * 1.1), add(b, uy * 1.1, -ux * 1.1)), w: 0.7, gear: true, far, thin: true });
}

/** Ski mit aufgebogener Schaufel; Bindung bei x, Unterkante y */
function ski(o: Out, x: number, y: number, back: number, front: number, far: boolean) {
  gearLine(o, `M${f(x - back)} ${f(y)}L${f(x + front)} ${f(y)}Q${f(x + front + 2.4)} ${f(y)} ${f(x + front + 2.9)} ${f(y - 1.9)}`, 1.15, far);
}

/* Szenen (ziehen vorbei, Tempo = Boden in Einheiten je Zyklus) ---------------------------------- */

/** Bergkette: Abstand und Höhe der Knicke */
const RIDGE = [[0, 0], [8, 13], [13, 9], [21, 20], [29, 11], [35, 15], [44, 6], [52, 12], [60.01, 0]];
function scenes(o: Out, speed: number) {
  const x0 = speed * TC;
  for (const s of O.scenes ?? []) {
    if (s === 'trees') {
      // Nadelbäume im Hintergrund (Parallaxe)
      const P = 26;
      const off = mod(x0 * 0.45, P);
      // Index fest an der Welt (nicht an der Schleife) – sonst springen Bäume/Steine, wenn `off` umläuft
      const n0 = Math.floor((x0 * 0.45) / P);
      for (let k = -1; k < 4; k++) {
        const h = 11 + mod(k + n0, 3) * 3;
        // senkrecht stehen, Fuß auf dem Hang (Szene ohne Drehung, Fußpunkt mitgedreht) – sonst schweben sie am Hang
        const { x, y } = world({ x: k * P - off + 8 + mod(k + n0, 2) * 7, y: G + 0.6 });
        scene(o, { d: `M${f(x)} ${f(y - h)}L${f(x + 3.6)} ${f(y - h * 0.45)}L${f(x + 2)} ${f(y - h * 0.45)}L${f(x + 4.6)} ${f(y)}L${f(x - 4.6)} ${f(y)}L${f(x - 2)} ${f(y - h * 0.45)}L${f(x - 3.6)} ${f(y - h * 0.45)}Z`, fill: true, o: 0.13, bg: true });
      }
    } else if (s === 'grass') {
      const P = 9.5;
      const off = mod(x0, P);
      // Index fest an der Welt (nicht an der Schleife) – sonst springen Bäume/Steine, wenn `off` umläuft
      const n0 = Math.floor(x0 / P);
      for (let k = -1; k < 8; k++) {
        const x = k * P - off + mod(k + n0, 3) * 1.3;
        scene(o, { d: `M${f(x - 1)} ${f(G + 0.4)}L${f(x - 0.4)} ${f(G - 1.5)}M${f(x)} ${f(G + 0.4)}L${f(x + 0.2)} ${f(G - 2.1)}M${f(x + 1)} ${f(G + 0.4)}L${f(x + 0.9)} ${f(G - 1.3)}`, w: 0.45, o: 0.4 });
      }
    } else if (s === 'ridge') {
      // blasse Bergkette weit hinten, zieht langsam mit (Nutzer 30.12.); endet am Boden
      const P = 60;
      const off = mod(x0 * 0.14, P);
      for (let k = -1; k < 2; k++) {
        const x = k * P - off;
        scene(o, { d: `M${f(x)} ${f(G + 0.9)}L${RIDGE.map(([dx, h]) => `${f(x + dx)} ${f(G - 1.5 - h * 0.75)}`).join('L')}L${f(x + P)} ${f(G + 0.9)}Z`, fill: true, o: 0.09, bg: true });
      }
    } else if (s === 'hills') {
      const P = 48;
      const off = mod(x0 * 0.2, P);
      for (let k = -1; k < 3; k++) {
        const x = k * P - off;
        scene(o, { d: `M${f(x)} ${f(G)}Q${f(x + 12)} ${f(G - 14)} ${f(x + 24)} ${f(G - 6)}Q${f(x + 36)} ${f(G + 1)} ${f(x + 48)} ${f(G)}Z`, fill: true, o: 0.12, bg: true });
      }
    } else if (s === 'road') {
      // Mittelstreifen + Fahrbahnrand
      const P = 10;
      const off = mod(x0, P);
      for (let k = -1; k < 8; k++) {
        const x = k * P - off;
        scene(o, { d: path({ x, y: G + 2.4 }, { x: x + 5, y: G + 2.4 }), w: 0.7, o: 0.45 });
      }
      scene(o, { d: path({ x: -8, y: G + 0.9 }, { x: 64, y: G + 0.9 }), w: 0.5, o: 0.25 });
    } else if (s === 'snowtrees') {
      // verschneite Fichten weit hinten (Parallaxe), Schneekappen als hellere Stufen
      const P = 23;
      const off = mod(x0 * 0.35, P);
      // Index fest an der Welt (nicht an der Schleife) – sonst springen Bäume/Steine, wenn `off` umläuft
      const n0 = Math.floor((x0 * 0.35) / P);
      for (let k = -1; k < 4; k++) {
        const h = 12 + mod(k + n0, 3) * 3.5;
        const x = k * P - off + 6 + mod(k + n0, 2) * 6;
        const y = G + 0.4;
        scene(o, { d: `M${f(x)} ${f(y - h)}L${f(x + 2.6)} ${f(y - h * 0.62)}L${f(x + 1.4)} ${f(y - h * 0.62)}L${f(x + 4)} ${f(y - h * 0.3)}L${f(x + 2.4)} ${f(y - h * 0.3)}L${f(x + 5)} ${f(y)}L${f(x - 5)} ${f(y)}L${f(x - 2.4)} ${f(y - h * 0.3)}L${f(x - 4)} ${f(y - h * 0.3)}L${f(x - 1.4)} ${f(y - h * 0.62)}L${f(x - 2.6)} ${f(y - h * 0.62)}Z`, fill: true, o: 0.12, bg: true });
        scene(o, { d: path({ x: x - 1.9, y: y - h * 0.62 }, { x: x - 1.1, y: y - h * 0.66 }, { x: x - 0.2, y: y - h * 0.6 }), w: 0.55, o: 0.22, bg: true });
      }
    } else if (s === 'loipe') {
      // gespurte Loipe: zwei Spurrillen, Schneekörner ziehen vorbei (Tempo = Gleiten)
      scene(o, { d: path({ x: -8, y: G + 1.0 }, { x: 64, y: G + 1.0 }), w: 0.5, o: 0.32 });
      scene(o, { d: path({ x: -8, y: G + 2.6 }, { x: 64, y: G + 2.6 }), w: 0.5, o: 0.22 });
      const P = 7;
      const off = mod(x0, P);
      // Index fest an der Welt (nicht an der Schleife) – sonst springen Bäume/Steine, wenn `off` umläuft
      const n0 = Math.floor(x0 / P);
      for (let k = -1; k < 10; k++) {
        const x = k * P - off + mod(k + n0, 3) * 0.9;
        scene(o, { d: path({ x, y: G + 1.8 }, { x: x + 1.6, y: G + 1.8 }), w: 0.4, o: 0.2 });
      }
    } else if (s === 'wind') {
      // Fahrtwind hinter dem Läufer
      for (let i = 0; i < 4; i++) {
        const t = frac(TC * 2 + i / 4);
        const x = 10 - t * 12;
        const y = 14 + i * 5.5;
        scene(o, { d: path({ x, y }, { x: x + 6 - t * 3, y }), w: 0.6, o: 0.45 * Math.sin(Math.PI * t) });
      }
    }
  }
}

/** Nur im Icon: Boden unter dem Hang. Kein Berg mehr hinter dem Bergwanderer (Nutzer 18.12.: Icon wirkte kleiner, Zusatz-Element) */
function iconExtras(o: Out, x0: number, x1: number) {
  if (O.iconGround) scene(o, { d: path({ x: x0, y: G + 0.6 }, { x: x1, y: G + 0.6 }), w: 1.2, ic: true });
}

/** Punkt aus dem Hang-Bild (gedreht um 28/29) in Bildkoordinaten */
function world(p: P): P {
  const a = (O.slope ?? 0) * RAD;
  const dx = p.x - 28;
  const dy = p.y - 29;
  return { x: 28 + dx * Math.cos(a) - dy * Math.sin(a), y: 29 + dx * Math.sin(a) + dy * Math.cos(a) };
}

/* Schneeschuh ------------------------------------------------------------------------------- */

/** Ovaler Ring (gefüllt, Loch per Gegenlauf), um rot Grad gedreht */
function ring(c: P, rx: number, ry: number, ix: number, iy: number, rot: number): string {
  const u = { x: Math.cos(rot * RAD), y: Math.sin(rot * RAD) };
  const e = (a: number, b: number, sweep: 0 | 1) =>
    `M${f(c.x - u.x * a)} ${f(c.y - u.y * a)}A${f(a)} ${f(b)} ${f(rot)} 1 ${sweep} ${f(c.x + u.x * a)} ${f(c.y + u.y * a)}A${f(a)} ${f(b)} ${f(rot)} 1 ${sweep} ${f(c.x - u.x * a)} ${f(c.y - u.y * a)}Z`;
  return e(rx, ry, 0) + e(ix, iy, 1);
}

/** Schneeschuh unter dem Schuh, leicht von oben (Oval mit Bespannung). Gelenk am Fußballen: beim Abdruck bleibt
 *  der Schuh flacher als der Fuß, in der Luft hängt das Ende nach unten (Spitze hoch). */
function snowshoe(o: Out, ankle: P, pitch: number, far: boolean) {
  const dir = { x: Math.cos(pitch * RAD), y: Math.sin(pitch * RAD) };
  const down = { x: -dir.y, y: dir.x };
  const ball = add(ankle, dir.x * 1.5 + down.x * 1.6, dir.y * 1.5 + down.y * 1.6);
  const a = pitch > 0 ? pitch * 0.3 : pitch * 0.85;
  const u = { x: Math.cos(a * RAD), y: Math.sin(a * RAD) };
  const c = add(ball, -u.x * 1.1, -u.y * 1.1);
  const ry = ICON ? 1.9 : 1.45;
  gearFill(o, ring(c, 5.2, ry, 4.1, ry * 0.42, a), far);
  // Bespannung (nur in der Animation)
  if (!ICON) o.push({ d: ring(c, 4.1, ry * 0.42, 0.01, 0.01, a), fill: true, gear: true, far, o: 0.35, detail: true });
}

/** Schnee: Fläche mit sanften Wehen, Spur der Schneeschuhe hinter der Figur, fallende Flocken (bg, ohne Drehung) */
function snowScene(o: Out, kind: string, speed: number, hx: number, half: number) {
  if (kind === 'snow') {
    const P = 22;
    const off = mod(speed * TC, P);
    const n0 = Math.floor((speed * TC) / P);
    let d = `M-30 ${f(G + 0.6)}`;
    for (let k = -2; k < 6; k++) {
      const x = k * P - off;
      d += `L${f(x)} ${f(G + 0.6)}Q${f(x + P * 0.3)} ${f(G - 0.9 - mod(k + n0, 2) * 0.6)} ${f(x + P * 0.6)} ${f(G + 0.6)}`;
    }
    scene(o, { d: d + `L90 ${f(G + 0.6)}V${f(G + 40)}H-30Z`, fill: true, o: 0.12 });
    // Abdrücke: jeder Fuß setzt einmal je Zyklus bei hx + half auf und wandert dann mit dem Boden nach hinten
    for (const ph of [0, 0.5])
      for (let k = 0; k < 4; k++) {
        const x = hx + half - speed * (frac(TC + ph) + k);
        if (x < -8) continue;
        scene(o, { d: ellipse({ x: x - 1.1, y: G + 0.9 }, 4.6, 0.6), fill: true, o: Math.max(0, 0.32 - (hx - x) * 0.008) });
      }
  } else if (kind === 'flakes') {
    for (let i = 0; i < 9; i++) {
      const t = frac(TC * 0.22 + i * 0.37);
      const x = mod(i * 7.3 + 3 - TC * speed * 0.15 + Math.sin(TAU * (t + i * 0.13)) * 1.6, 60) - 2;
      const y = -2 + t * 44;
      scene(o, { d: circle({ x, y }, 0.38 + (i % 3) * 0.14), fill: true, o: 0.5 * Math.min(1, (1 - t) * 4), bg: true });
    }
  }
}

/* Gehen / Bergwandern ------------------------------------------------------------------------- */

/** Rollbewegung des Fußes: Fersenaufsatz → flach → Abdruck über die Spitze */
const lift = (pitch: number) => (pitch > 0 ? 2.5 * Math.sin(pitch * RAD) : 0.7 * Math.sin(-pitch * RAD));

function footWalk(q: number, hx: number, half: number, stance: number): { ankle: P; pitch: number } {
  q = frac(q);
  const y0 = G - 1.3 - (O.shoe ? 0.6 : 0);
  const toeOff = O.shoe ? 22 : 30;
  const strike = -16;
  let x: number;
  let y: number;
  let pitch: number;
  if (q < stance) {
    const s = q / stance;
    x = hx + half - 2 * half * s;
    y = y0;
    pitch = s < 0.15 ? strike * (1 - s / 0.15) : s > 0.62 ? toeOff * smooth((s - 0.62) / 0.38) : 0;
  } else {
    const s = (q - stance) / (1 - stance);
    x = hx - half + 2 * half * smooth(s);
    y = y0 - (2.0 + (O.step ?? 0)) * Math.sin(Math.PI * s);
    pitch = toeOff + (strike - toeOff) * smooth(s);
  }
  return { ankle: { x, y: y - lift(pitch) }, pitch };
}

/* Bergwandern: steil über kniehohe Felsstufen (Nutzer 30.12.) – jeder Fuß lässt eine Stufe aus, der Körper steigt gleichmäßig mit */
const TREAD = 7;
const RISE = 5.6;
const STEP_STANCE = 0.6;
/** Knöchel bezogen auf die Hüfte beim Aufsetzen */
const LAND = { x: 4.6, y: 9.3 };
/** feste Zufallszahl −1 … 1 je Stelle im Fels */
const rnd = (n: number, k: number) => frac(Math.sin(n * 12.9898 + k * 78.233) * 43758.5453) * 2 - 1;
const hold = (n: number) => ({ x: rnd(n, 1) * 0.9, y: rnd(n, 2) * 1.3 });
/** Fuß (oder Stockspitze) t Zyklen nach dem Aufsetzen, bezogen auf die Hüfte */
function footClimb(t: number, up: number): { x: number; y: number; s: number } {
  const q = frac(t);
  // Tritt n (jeder Fuß nimmt jeden zweiten) liegt mal höher, mal weiter vorn
  const n = Math.round(2 * (TC + mod(t - TC + 0.25, 1) - 0.25 - q));
  const [a, b] = [hold(n), hold(n + 2)];
  const run = 2 * TREAD * STEP_STANCE;
  const rise = 2 * RISE * STEP_STANCE;
  if (q < STEP_STANCE) return { x: LAND.x + a.x - (run * q) / STEP_STANCE, y: LAND.y + a.y + (rise * q) / STEP_STANCE, s: -q / STEP_STANCE };
  const s = (q - STEP_STANCE) / (1 - STEP_STANCE);
  // erst hoch, dann nach vorn: das Knie kommt über die Stufe
  const fx = smooth(clamp01((s - 0.12) / 0.88));
  const fy = smooth(clamp01(s * 1.25));
  return { x: LAND.x - run + run * fx + a.x + (b.x - a.x) * fx, y: LAND.y + rise - rise * fy + a.y + (b.y - a.y) * fy - up * Math.sin(Math.PI * s), s };
}
/** Gipfel weit hinten, unten genau an der Kante `edge`, damit nichts durch Fels oder Schnee scheint; `tilt` = Anstieg der Kette */
function peaksAbove(o: Out, shift: number, tilt: number, edge: (x: number) => number) {
  const P = 60;
  const px = mod(shift, P);
  const top = (x: number) => {
    const u = mod(x + px, P);
    const i = RIDGE.findIndex(([d]) => d > u) || 1;
    const [a, b] = [RIDGE[i - 1], RIDGE[i]];
    return G + 3 - (x - 28) * tilt - (a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0])) * 1.15;
  };
  const xs = Array.from({ length: 131 }, (_, i) => i / 2 - 5);
  scene(o, { d: `M${xs.map((x) => `${f(x)} ${f(Math.min(top(x), edge(x)))}`).join('L')}L${[...xs].reverse().map((x) => `${f(x)} ${f(edge(x))}`).join('L')}Z`, fill: true, o: 0.12, bg: true });
}
/** blasse Fichten am Hang */
function firsOn(o: Out, shift: number, foot: (x: number) => number) {
  const P = 21;
  const off = mod(shift, P);
  const n1 = Math.floor(shift / P);
  for (let k = -1; k < 4; k++) {
    const n = k + n1;
    const h = 11 + mod(n, 3) * 3;
    const x = k * P - off + 6 + mod(n, 2) * 6;
    const y = foot(x);
    scene(o, { d: `M${f(x)} ${f(y - h)}L${f(x + 3.2)} ${f(y - h * 0.45)}L${f(x + 1.8)} ${f(y - h * 0.45)}L${f(x + 4.2)} ${f(y)}L${f(x - 4.2)} ${f(y)}L${f(x - 1.8)} ${f(y - h * 0.45)}L${f(x - 3.2)} ${f(y - h * 0.45)}Z`, fill: true, o: 0.14, bg: true });
  }
}
function stepper(p: number): Pose {
  const o: Out = [];
  const hip = { x: 22, y: 22.6 - 0.4 * Math.cos(2 * TAU * (p - 0.25)) };
  const base = { x: 22, y: 22.6 };
  const lean = 24 + 3 * Math.cos(2 * TAU * (p - 0.08));
  const shoulder = at(hip, 11, 180 - lean);
  // Gipfel und Bäume weit hinten ziehen mit
  const slope = RISE / TREAD;
  const line = (x: number) => base.y + LAND.y + 1.7 - (x - base.x - LAND.x - 0.8) * slope;
  // Fels: trägt genau dort, wo ein Fuß aufsetzt; dazwischen jede Stelle anders (Nutzer: „nicht eine Treppe“)
  const n0 = Math.floor(2 * TC) - 6;
  const spot = (n: number) => ({ x: base.x + LAND.x + hold(n).x + (n - 2 * TC) * TREAD, y: base.y + LAND.y + 1.8 + hold(n).y - (n - 2 * TC) * RISE });
  const ground: P[] = [];
  for (let n = n0; n < n0 + 16; n++) {
    const a = spot(n);
    const b = spot(n + 1);
    const w = b.x - a.x;
    const h = b.y - a.y;
    ground.push({ x: a.x - 1.5, y: a.y + 0.7 + 0.3 * rnd(n, 3) }, { x: a.x - 0.4, y: a.y }, { x: a.x + 2.5, y: a.y - 0.25 - 0.25 * rnd(n, 4) });
    ground.push({ x: a.x + w * 0.52, y: a.y + h * (0.3 + 0.16 * rnd(n, 5)) }, { x: a.x + w * 0.66, y: a.y + h * (0.55 + 0.14 * rnd(n, 6)) });
  }
  const stair = (x: number) => {
    const i = Math.max(1, ground.findIndex((g) => g.x > x));
    const [a, b] = [ground[i - 1], ground[i]];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x || 1);
  };
  peaksAbove(o, 2 * TREAD * TC * 0.14, 0.3, stair);
  firsOn(o, 2 * TREAD * TC * 0.4, (x) => line(x) + 1);
  scene(o, { d: `M-20 120L${ground.map((g) => `${f(g.x)} ${f(g.y)}`).join('L')}L90 120Z`, fill: true, o: 0.34 });
  const limb = (q: number, isFar: boolean) => {
    const a = footClimb(q, 1.6);
    const pitch = a.s < 0 ? (a.s < -0.7 ? 34 * smooth((-a.s - 0.7) / 0.3) : 0) : 34 * (1 - smooth(clamp01(a.s * 1.4))) - 8 * Math.sin(Math.PI * a.s);
    leg(o, hip, { x: base.x + a.x, y: base.y + a.y - (pitch > 0 ? 2.2 * Math.sin(pitch * RAD) : 0) }, pitch, isFar, true);
  };
  const reach = (q: number, isFar: boolean) => {
    const t = footClimb(q, 0.8);
    const tip = { x: base.x + t.x + 3.4, y: base.y + t.y + 1.7 };
    const hx = shoulder.x + 4.6 + 0.4 * (tip.x - base.x - 4);
    const raw = { x: hx, y: tip.y - Math.sqrt(Math.max(1, 17.2 ** 2 - (hx - tip.x) ** 2)) };
    const elbow = joint(shoulder, raw, 5.6, 5.4, -1);
    const k = Math.hypot(raw.x - elbow.x, raw.y - elbow.y) || 1;
    const hand = { x: elbow.x + ((raw.x - elbow.x) * 5.4) / k, y: elbow.y + ((raw.y - elbow.y) * 5.4) / k };
    pole(o, hand, tip, isFar);
    arm(o, shoulder, elbow, hand, isFar);
  };
  reach(p, true);
  limb(p + 0.5, true);
  pack(o, hip, shoulder, lean);
  torso(o, hip, shoulder);
  head(o, shoulder, lean, O.hat);
  limb(p, false);
  reach(p + 0.5, false);
  return { shapes: o, rot: 0 };
}

/** Icon Wandern/Bergwandern: großer Schritt mit Stock vor dem Körper; am Berg hoher Tritt auf dem Fels unter dem Gipfel */
function iconHiker(high: boolean): Pose {
  const o: Out = [];
  const hip = high ? { x: 20.5, y: 20.6 } : { x: 21.5, y: 24.2 };
  const lean = high ? 21 : 5;
  const shoulder = at(hip, 11, 180 - lean);
  const elbow = at(shoulder, 5.6, high ? 34 : 24);
  const hand = at(elbow, 5.2, high ? 104 : 98);
  if (high) leg(o, hip, { x: 13.4, y: 34 }, 24, false, true);
  else leg(o, hip, { x: 14.6, y: 38 }, 26, false, true);
  pack(o, hip, shoulder, lean);
  torso(o, hip, shoulder);
  head(o, shoulder, lean, O.hat);
  if (high) leg(o, hip, { x: 28, y: 27.2 }, -4, false, true);
  else leg(o, hip, { x: 28.2, y: 39.4 }, -10, false, true);
  arm(o, shoulder, elbow, hand, false);
  o.push({ d: path({ x: hand.x - (high ? 0.2 : 0), y: hand.y - 3.4 }, high ? { x: hand.x + 1.2, y: 26.4 } : { x: hand.x + 0.9, y: G }), w: 1, gear: true, thin: true });
  if (high) o.push({ d: 'M2.6 45Q1.4 45 2.2 44.1L9.6 38.2L17.2 37.3L20 34.8L22.4 34.1L24.3 30.8L31.6 30L38.4 19.4Q39.1 18.3 39.8 19.4L41.8 23.4L43.2 22.2Q43.9 21.7 44.1 22.6L47.6 43.9Q47.7 45 46.6 45Z', fill: true, gear: true });
  return { shapes: o, rot: 0 };
}

function walker(p: number): Pose {
  if (ICON && (O === STYLE.walk || O === STYLE.mountain)) return iconHiker(O === STYLE.mountain);
  if (O === STYLE.mountain) return stepper(p);
  const o: Out = [];
  const hx = 25;
  const lean = O.lean ?? 5;
  const stance = 0.62;
  const half = (O.half ?? 5.4) * (ICON ? 1.3 : 1); // Icon: weiter Schritt, Beine als klares V
  const wave = Math.cos(2 * TAU * (p - stance / 2));
  const hip = { x: hx, y: 24.4 - 0.45 * wave };
  const shoulder = at(hip, 11, 180 - lean);
  const swing = Math.cos(TAU * p); // Arme gegengleich zu den Beinen
  const armPose = (side: number) => {
    const a = -26 * side * swing + 2;
    const elbow = at(shoulder, 5.6, a);
    const hand = at(elbow, 5.4, a + 24);
    return { elbow, hand };
  };
  scenes(o, (2 * half) / stance);
  for (const k of O.scenes ?? []) if (k === 'snow' || k === 'flakes') snowScene(o, k, (2 * half) / stance, hx, half);
  iconExtras(o, hx - 11, hx + 13);
  shadow(o, hx + 1, 8);
  const fwd = O.poleFwd ?? 3;
  // ferne Seite; ferner Stock geht mit dem nahen Fuß
  const farFoot = footWalk(p + 0.5, hx, half, stance);
  const farArm = armPose(-1);
  const g1 = footWalk(p, hx, half, stance);
  if (!ICON) pole(o, farArm.hand, { x: Math.max(farArm.hand.x + 0.5, g1.ankle.x + fwd), y: G }, true);
  arm(o, shoulder, farArm.elbow, farArm.hand, true);
  // Icon: vorderes Bein kräftig (blass las man hinteres Bein + Stock als Schritt – Nutzer: Stock wie ein Bein)
  if (O.shoe) snowshoe(o, farFoot.ankle, farFoot.pitch, !ICON);
  leg(o, hip, farFoot.ankle, farFoot.pitch, !ICON, true);
  // Körper
  pack(o, hip, shoulder, lean);
  torso(o, hip, shoulder);
  head(o, shoulder, lean, O.hat);
  // nahe Seite
  const near = footWalk(p, hx, half, stance);
  if (O.shoe) snowshoe(o, near.ankle, near.pitch, false);
  leg(o, hip, near.ankle, near.pitch, false, true);
  // Icon: Arm angewinkelt nach vorn, Stock fast senkrecht mit Griff über der Hand (Nutzer 29.11.: flach schräg vorn
  // mit tiefer Hand sah aus wie ein Blindenstock; davor: Stock wie ein Bein). Nur noch Schneeschuh.
  // Icon-Stock: früher Schneeschuh und Bergwandern (Berater 18.12.) – Nutzer 20.12.: alle Geh-Figuren im Icon ohne Stock
  const iconPole = false as boolean;
  const nearArm = iconPole ? (() => { const elbow = at(shoulder, 5.6, 20 - lean); return { elbow, hand: at(elbow, 5.0, 80 - lean) }; })() : armPose(1);
  arm(o, shoulder, nearArm.elbow, nearArm.hand, false);
  const g2 = footWalk(p + 0.5, hx, half, stance);
  // Wandern (29.11., Variante A) und Bergwandern (30.11., Berg statt Stock) im Icon ganz ohne Stock
  if (!ICON || iconPole) pole(o, ICON ? add(nearArm.hand, 0, -0.8) : nearArm.hand, { x: ICON ? nearArm.hand.x + 3.5 : Math.max(nearArm.hand.x + 0.5, g2.ankle.x + fwd), y: G }, false);
  return { shapes: o, rot: O.slope ?? 0 };
}

/* Klettersteig ----------------------------------------------------------------------------- */

/** Klettergurt + Klettersteigset (Y-Schlinge, Karabiner am Seil) */
function harness(o: Out, hip: P, lean: number, clips: P[]) {
  const front = at(at(hip, 0.6, 180 - lean), 1.5, 90 - lean);
  gearFill(o, seg(at(at(hip, 0.6, 180 - lean), 2, 270 - lean), front, 0.7, 0.7));
  clips.forEach((c, i) => {
    const mid = { x: (front.x + c.x) / 2 + (i ? 0.6 : -0.6), y: Math.max(front.y, c.y) + 1.8 };
    gearLine(o, `M${f(front.x)} ${f(front.y)}Q${f(mid.x)} ${f(mid.y)} ${f(c.x)} ${f(c.y + 1)}`, 0.55);
    gearLine(o, ellipse(add(c, 0, 0.2), 0.65, 1.15), 0.5);
  });
}

/** An der geneigten Platte (Bild um 26° gedreht): Hände greifen das Drahtseil, Füße stehen auf Reibung;
 *  Fels, Seil und Verankerungen wandern nach unten, die Figur steigt. */
function climber(p: number): Pose {
  const o: Out = [];
  const D = 12; // Höhe je Zyklus
  const WX = 34.5;
  const scroll = D * TC;
  // Fels mit unruhiger Kante + Risse
  const P = 15;
  const pts: string[] = [];
  for (let y = -14; y <= 60; y += 1.5) {
    const yy = y + mod(scroll, P);
    const j = 0.7 * Math.sin((yy * TAU) / P) + 0.4 * Math.sin((yy * TAU * 3) / P + 1);
    pts.push(`${f(WX + 0.6 + j)} ${f(y)}`);
  }
  scene(o, { d: `M70 -14L${pts.join('L')}L70 60Z`, fill: true, o: 0.2 });
  const offR = mod(scroll, 20);
  for (let k = -1; k < 4; k++) {
    const y = k * 20 + offR;
    scene(o, { d: `M${f(WX + 2)} ${f(y)}l2.4 2.2l-1 2.6l2.2 2`, w: 0.45, o: 0.35 });
  }
  // Drahtseil + Verankerungen, Tritte im Fels
  const cx = WX - 1.6;
  scene(o, { d: path({ x: cx, y: -14 }, { x: cx, y: 60 }), w: 0.55, o: 0.85 });
  scene(o, { d: path({ x: cx, y: 2 }, { x: cx, y: 42 }), w: 0.8, ic: true });
  const offA = mod(scroll, 22);
  for (let k = -1; k < 4; k++) {
    const y = k * 22 + offA;
    scene(o, { d: path({ x: WX + 0.3, y }, { x: cx - 0.2, y }), w: 0.9, o: 0.9 });
  }
  const offS = mod(scroll, 12) + 9;
  for (let k = -3; k < 5; k++) {
    const y = offS + k * 12 - 12;
    scene(o, { d: `M${f(WX + 0.4)} ${f(y + 1.2)}Q${f(WX - 1.3)} ${f(y + 0.4)} ${f(WX + 0.4)} ${f(y - 0.9)}Z`, fill: true, o: 0.55 });
  }
  // Körper: an der Platte aufrecht, Gewicht über den Füßen
  const lean = 4;
  const hip = { x: 22.5, y: 25.5 + 0.55 * Math.cos(2 * TAU * p) };
  const shoulder = at(hip, 11, 180 - lean);
  const grip = (q: number, top: number, x: number) => {
    q = frac(q);
    const st = 0.62;
    const drop = D * st;
    if (q < st) return { x, y: top + D * q };
    const s = (q - st) / (1 - st);
    return { x: x - 2.4 * Math.sin(Math.PI * s), y: top + drop - drop * smooth(s) - 0.8 * Math.sin(Math.PI * s) };
  };
  const hand = (q: number) => grip(q, 9, cx - 0.6);
  const foot = (q: number) => {
    const g = grip(q, 33, WX - 2.7);
    return { x: g.x, y: g.y - 1.3 };
  };
  const fh = hand(p + 0.5);
  arm(o, shoulder, joint(shoulder, fh, 5.6, 5.2, -1), fh, true);
  const ff = foot(p);
  leg(o, hip, ff, -18, true, true);
  pack(o, hip, shoulder, lean);
  harness(o, hip, lean, [{ x: cx, y: 17 }, { x: cx, y: 12.5 }]);
  torso(o, hip, shoulder);
  head(o, shoulder, -8, O.hat);
  const nf = foot(p + 0.5);
  leg(o, hip, nf, -18, false, true);
  const nh = hand(p);
  arm(o, shoulder, joint(shoulder, nh, 5.6, 5.2, -1), nh, false);
  return { shapes: o, rot: 26 };
}

/* Laufen ---------------------------------------------------------------------------------- */

/** Catmull-Rom durch Stützpunkte [s, x, y, pitch] (s aufsteigend 0…1) */
function spline(keys: number[][], s: number): number[] {
  let i = 0;
  while (i < keys.length - 2 && s > keys[i + 1][0]) i++;
  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k3 = keys[Math.min(keys.length - 1, i + 2)];
  const t = clamp01((s - k1[0]) / (k2[0] - k1[0] || 1));
  const t2 = t * t;
  const t3 = t2 * t;
  return [1, 2, 3].map((j) => 0.5 * (2 * k1[j] + (-k0[j] + k2[j]) * t + (2 * k0[j] - 5 * k1[j] + 4 * k2[j] - k3[j]) * t2 + (-k0[j] + 3 * k1[j] - 3 * k2[j] + k3[j]) * t3));
}

/** Fußbahn beim Laufen relativ zur Hüfte: [s, dx, Höhe über Boden, Neigung] – Abdruck, Ferse hoch zum Gesäß, Knie vor, Aufsetzen */
const RUN_SWING = [
  [0, -6.4, 0.3, 42],
  [0.22, -8.6, 5.6, 62],
  [0.45, -4.6, 10.2, 48],
  [0.66, 2.4, 9.4, 8],
  [0.86, 6.4, 4.0, -12],
  [1, 4.6, 0, -6],
];
const RUN_STANCE = 0.36;

/** k = Schrittlänge (Tempo: weiter) */
function footRun(q: number, hx: number, k: number): { ankle: P; pitch: number } {
  q = frac(q);
  const y0 = G - 1.3;
  if (q < RUN_STANCE) {
    const s = q / RUN_STANCE;
    const x = hx + 4.6 * k - 11 * k * s;
    const pitch = s < 0.2 ? -6 * (1 - s / 0.2) : s > 0.55 ? 42 * smooth((s - 0.55) / 0.45) : 0;
    return { ankle: { x, y: y0 - lift(pitch) }, pitch };
  }
  const [dx, h, pitch] = spline(RUN_SWING, (q - RUN_STANCE) / (1 - RUN_STANCE));
  return { ankle: { x: hx + dx * k, y: y0 - h * (0.8 + 0.2 * k) - lift(pitch) }, pitch };
}

function runner(p: number): Pose {
  const o: Out = [];
  const hx = 25.5;
  const k = O.half ?? 1;
  // tiefster Punkt mitten im Stützen (Knie federt), höchster in der Flugphase
  const wave = Math.cos(2 * TAU * (p - RUN_STANCE / 2));
  // locker (Nutzer: wirkte steif): mehr Federn, Oberkörper wippt mit, Arme schwingen weit, Ellbogen öffnet nach hinten
  const hip = { x: hx, y: 24.1 + 1.3 * wave };
  const lean = (O.lean ?? 9) + 3.5 * Math.cos(2 * TAU * (p - 0.12));
  const swing = Math.cos(TAU * (p + 0.04));
  const shoulder = add(at(hip, 11, 180 - lean), 0, 0.35 * Math.cos(2 * TAU * (p - 0.2)));
  const armPose = (side: number) => {
    const sw = side * swing;
    const a = -46 * k * sw + 8;
    const elbow = at(shoulder, 5.5, a);
    const hand = at(elbow, 4.9, a + 84 + 22 * Math.max(0, sw) - 10 * Math.max(0, -sw));
    return { elbow, hand };
  };
  scenes(o, (11 * k) / RUN_STANCE);
  shadow(o, hx + 1, 8.5);
  const ff = footRun(p + 0.5, hx, k);
  const fa = armPose(-1);
  arm(o, shoulder, fa.elbow, fa.hand, true);
  leg(o, hip, ff.ankle, ff.pitch, true);
  pack(o, hip, shoulder, lean);
  torso(o, hip, shoulder);
  head(o, shoulder, lean, O.hat);
  const nf = footRun(p, hx, k);
  leg(o, hip, nf.ankle, nf.pitch, false);
  const na = armPose(1);
  arm(o, shoulder, na.elbow, na.hand, false);
  return { shapes: o, rot: 0 };
}

/* Rad ------------------------------------------------------------------------------------- */
// Maße nach echten Rädern (≈ 0,021 px je mm): Laufrad 700 mm, Radstand 1000–1180 mm, Kettenstrebe 430 mm,
// Sitzwinkel 73°, Sitzhöhe 740 mm über Tretlager, Kurbel 172 mm. Die Haltung folgt aus der Lenkerposition.

type BikeSpec = {
  r: number; tire: number; wb: number; chain: number; drop: number; fork: number; headLen: number; top: number;
  /** Griff relativ zum Steuerrohr oben */ grip: P; reach: number; tube: number;
};
const BIKES: Record<'bike' | 'mtb' | 'road', BikeSpec> = {
  // Trekkingrad: hohes Steuerrohr, Lenker nach hinten gebogen → aufrecht
  bike: { r: 7.1, tire: 1.7, wb: 22.6, chain: 9.3, drop: 1.4, fork: 8.4, headLen: 4.8, top: 11.4, grip: { x: -1.2, y: -3.2 }, reach: 11.3, tube: 1.35 },
  // Rennrad: kurzes Steuerrohr, Unterlenker → tief gebückt
  road: { r: 7.3, tire: 1.05, wb: 21, chain: 8.6, drop: 1.5, fork: 7.7, headLen: 2.9, top: 11.6, grip: { x: 3.2, y: 2.4 }, reach: 10.6, tube: 1.25 },
  // MTB: Federgabel, breite Stollenreifen, langer Radstand
  mtb: { r: 6.9, tire: 2.6, wb: 24, chain: 9.3, drop: 0.9, fork: 10.6, headLen: 2.4, top: 9.6, grip: { x: 1.4, y: -1.3 }, reach: 10.4, tube: 1.7 },
};
const SEAT = 73 * RAD;
const HEAD = 69 * RAD;

/** MTB-Gelände in Bildschirm-px (Periode TRAIL): Steine, eine Wurzel, feine Rauheit */
const TRAIL = 96;
const ROCKS: [number, number, number][] = [[14, 3.2, 3.1], [19.8, 1.5, 1.4], [40, 2.4, 2.1], [52, 1.3, 1.1], [64, 3.6, 2.6], [69, 1.3, 1.0], [84, 4.8, 1.0]];
const wrap = (d: number) => ((((d % TRAIL) + TRAIL * 1.5) % TRAIL) - TRAIL / 2);
function trail(xw: number): number {
  let h = 0.28 * Math.sin((xw * 9 * TAU) / TRAIL) ** 2 + 0.22 * Math.sin((xw * 23 * TAU) / TRAIL + 1) ** 2;
  for (const [x, w, hh] of ROCKS) {
    const d = wrap(xw - x);
    if (Math.abs(d) < w) h = Math.max(h, hh * Math.cos(((d / w) * Math.PI) / 2) ** 0.7);
  }
  return h;
}
/** Hub eines Rads (Außenradius R): der Kreis liegt auf dem höchsten Geländepunkt unter sich auf */
function wheelLift(xw: number, R: number): number {
  let m = 0;
  for (let i = -8; i <= 8; i++) {
    const d = (i / 8) * R * 0.8;
    m = Math.max(m, trail(xw + d) - (R - Math.sqrt(R * R - d * d)));
  }
  return m;
}

function bike(p: number, kind: 'bike' | 'mtb' | 'road'): Pose {
  const o: Out = [];
  const b = BIKES[kind];
  const road = kind === 'road';
  const mtb = kind === 'mtb';
  const outer = b.r + b.tire / 2;
  const axleY = G - outer + 0.2;
  const rear = { x: 28 - b.wb / 2, y: axleY };
  const front = { x: rear.x + b.wb, y: axleY };
  // ganzes Rad samt Fahrer etwas kleiner, damit der Kopf Luft hat (um den Bodenmittelpunkt)
  const SC = 0.86;
  const scr = (x: number) => 28 + (x - 28) * SC;
  const turns = O.turns ?? 1;
  const th = TAU * p * turns;
  // MTB: Gelände zieht vorbei, Räder liegen auf (Hub in Rad-Koordinaten)
  const shift = mtb ? TRAIL * TC * (O.trailSpeed ?? 1) : 0;
  const lf = mtb ? wheelLift(scr(front.x) + shift, outer * SC) / SC : 0;
  const lr = mtb ? wheelLift(scr(rear.x) + shift, outer * SC) / SC : 0;
  const bb = { x: rear.x + b.chain, y: axleY + b.drop };
  const seatDir = { x: -Math.cos(SEAT), y: -Math.sin(SEAT) };
  const saddle = add(bb, seatDir.x * 15.4, seatDir.y * 15.4);
  const cluster = add(bb, seatDir.x * b.top, seatDir.y * b.top);
  const up = { x: -Math.cos(HEAD), y: -Math.sin(HEAD) };
  const headLow = add(front, up.x * b.fork, up.y * b.fork);
  const headTop = add(headLow, up.x * b.headLen, up.y * b.headLen);
  let hand = add(headTop, b.grip.x, b.grip.y);
  // MTB: leicht über dem Sattel, federt Stöße mit Armen und Beinen ab (Körper hebt sich nur halb so viel wie das Rad)
  const hip = mtb ? add(saddle, -0.7, -1.9 + 0.55 * ((lf + lr) / 2)) : add(saddle, 0.3, -1.1);
  let lean: number;
  let elbow: P;
  let shoulder: P;
  const pad = add(headTop, 0.8, -1.6); // Zeitfahr-Aufsatz: Armauflage
  if (O.tt) {
    // Zeitfahren: Unterarme auf dem Aufsatz, Oberarm senkrecht, Rücken flach
    hand = add(pad, 4.6, -0.2);
    let lo = 40;
    let hi = 89;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (at(hip, 12.2, 180 - mid).y < pad.y - 5.6) lo = mid;
      else hi = mid;
    }
    lean = (lo + hi) / 2;
    shoulder = at(hip, 12.2, 180 - lean);
    elbow = pad;
  } else {
    // Oberkörper so weit vorbeugen, dass die Hände entspannt den Griff erreichen
    let lo = 5;
    let hi = 85;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const s = at(hip, 12.2, 180 - mid);
      if (Math.hypot(hand.x - s.x, hand.y - s.y) > b.reach) lo = mid;
      else hi = mid;
    }
    lean = (lo + hi) / 2;
    shoulder = at(hip, 12.2, 180 - lean);
    elbow = joint(shoulder, hand, 6.3, 5.9, -1);
  }
  const crank = 3.6;
  const pedal = (a: number): P => ({ x: bb.x + crank * Math.cos(a), y: bb.y + crank * Math.sin(a) });
  const foot = (a: number) => {
    const pitch = 12 + 10 * Math.sin(a - 0.5);
    const pd = pedal(a);
    const dir = { x: Math.cos(pitch * RAD), y: Math.sin(pitch * RAD) };
    return { ankle: { x: pd.x - dir.x * 1.7 + dir.y * 1.25, y: pd.y - dir.y * 1.7 - dir.x * 1.25 }, pitch, pd };
  };

  let tf = `translate(28 ${G}) scale(${SC}) translate(-28 ${-G})`;
  scenes(o, b.r * 1.6 * TAU * turns * SC);
  iconExtras(o, 8, 48);
  if (mtb) {
    // Erde (fein gewellt) + Steine, fest im Bild; das Rad nickt darüber
    const pts: string[] = [];
    for (let x = -8; x <= 64; x += 1) pts.push(`${f(x)} ${f(G + 0.4 - trail(x + shift))}`);
    scene(o, { d: `M-8 ${G + 1.4}L${pts.join('L')}L64 ${G + 1.4}Z`, fill: true, o: 0.22 });
    for (const [x0, w, hh] of ROCKS) {
      if (hh < 1) continue;
      const xs = wrap(x0 - shift - 28) + 28;
      if (xs < -10 || xs > 66) continue;
      scene(o, { d: `M${f(xs - w)} ${f(G + 0.5)}Q${f(xs - w * 0.9)} ${f(G - hh * 0.8)} ${f(xs - w * 0.15)} ${f(G - hh + 0.3)}Q${f(xs + w * 0.6)} ${f(G - hh * 1.02 + 0.3)} ${f(xs + w)} ${f(G + 0.5)}Z`, fill: true, o: 0.55 });
    }
    const deg = -Math.atan2(lf - lr, b.wb) / RAD;
    tf += ` translate(0 ${f(-lr)}) rotate(${f(deg)} ${f(rear.x)} ${f(rear.y)})`;
  }
  scene(o, { d: ellipse({ x: 28, y: G + 0.4 }, (b.wb / 2 + outer) * SC, 1.05), fill: true, o: 0.1 });

  const wheel = (c: P, isRear: boolean) => {
    const rot = th * 1.6;
    if (kind === 'bike') gearLine(o, `M${f(c.x - (b.r + 1.6) * Math.cos(0.35))} ${f(c.y - (b.r + 1.6) * Math.sin(0.35))}A${f(b.r + 1.6)} ${f(b.r + 1.6)} 0 0 1 ${f(c.x + (b.r + 1.6) * Math.cos(0.35))} ${f(c.y - (b.r + 1.6) * Math.sin(0.35))}`, 0.8); // Schutzblech
    gearLine(o, circle(c, b.r), b.tire);
    if (mtb) {
      // Stollen (auch im Icon – Nutzer: dort deutlich MTB-Reifen)
      for (let i = 0; i < 18; i++) {
        const a = rot + (i * TAU) / 18;
        const r0 = b.r + b.tire / 2 - 0.1;
        gearLine(o, path(add(c, r0 * Math.cos(a), r0 * Math.sin(a)), add(c, (r0 + 0.55) * Math.cos(a), (r0 + 0.55) * Math.sin(a))), 0.75);
      }
    }
    if (O.disc && isRear) {
      // Scheibenrad mit kleiner Marke, damit man das Drehen sieht
      gearFill(o, circle(c, b.r - 0.4), false, 0.85);
      o.push({ d: path(add(c, -2.2 * Math.cos(rot), -2.2 * Math.sin(rot)), add(c, -4.2 * Math.cos(rot), -4.2 * Math.sin(rot))), w: 0.5, gear: true, o: 0.6, detail: true });
    } else {
      if (road) gearLine(o, circle(c, b.r - 1.5), 1.7, false, 0.9); // Hochprofilfelge
      else o.push({ d: circle(c, b.r - b.tire / 2 - 0.35), w: 0.5, gear: true, o: 0.6, detail: true });
      const n = road ? 3 : 6;
      const rs = road ? b.r - 2.3 : b.r - b.tire / 2 - 0.5;
      for (let i = 0; i < n; i++) {
        const a = rot + (i * Math.PI) / n;
        o.push({ d: path(add(c, -rs * Math.cos(a), -rs * Math.sin(a)), add(c, rs * Math.cos(a), rs * Math.sin(a))), w: 0.28, gear: true, o: 0.45, detail: true });
      }
    }
    gearFill(o, circle(c, 0.8));
  };
  wheel(rear, true);
  wheel(front, false);
  // ferne Kurbel + Bein
  const ff = foot(th + Math.PI);
  gearLine(o, path(bb, ff.pd), 1.1, true);
  leg(o, hip, ff.ankle, ff.pitch, true);
  // Rahmen
  const t = b.tube;
  gearLine(o, path(rear, bb), t);
  gearLine(o, path(rear, add(cluster, 0.15, 0.5)), t - 0.2);
  gearLine(o, path(bb, cluster), t + 0.1);
  gearLine(o, path(cluster, add(headTop, 0, 0.7)), t);
  gearLine(o, path(bb, add(headLow, 0.1, -0.6)), t + 0.35);
  gearLine(o, path(headLow, headTop), t + 0.7);
  if (mtb) {
    // Federgabel: dicke Standrohre oben, Tauchrohre unten; Fully: Dämpfer im Rahmen
    const mid = add(headLow, -up.x * 4.6, -up.y * 4.6);
    gearLine(o, path(headLow, mid), 1.5);
    gearLine(o, path(add(mid, up.x * 0.4, up.y * 0.4), front), 2.3);
    gearLine(o, path(add(cluster, 0.6, 2.4), add(bb, 3.6, -4.2)), 1.6);
  } else {
    gearLine(o, `M${f(headLow.x)} ${f(headLow.y)}Q${f(front.x - 0.4)} ${f(front.y - 2.2)} ${f(front.x)} ${f(front.y)}`, 1.15);
  }
  if (kind === 'bike') {
    // Gepäckträger
    const rackY = rear.y - b.r - 2.3;
    gearLine(o, path({ x: rear.x - 3.6, y: rackY }, { x: rear.x + 3.4, y: rackY }, add(cluster, 0.4, 1.2)), 0.8);
    gearLine(o, path({ x: rear.x - 2.8, y: rackY }, rear), 0.7);
    if (O.panniers) {
      // Packtasche hinten + Lenkertasche
      gearFill(o, `M${f(rear.x - 4.4)} ${f(rackY + 0.4)}h7.6q.8 0 .8 .8v5.4q0 1.4-1.4 1.4h-5.8q-1.6 0-1.6-1.6v-5.2q0-.8.4-.8z`, false, 0.95);
      o.push({ d: path({ x: rear.x - 3.6, y: rackY + 2.6 }, { x: rear.x + 2.8, y: rackY + 2.6 }), w: 0.4, gear: true, o: 0.4, detail: true });
      gearFill(o, seg(add(headTop, 0.4, -0.2), add(headTop, 2.4, 1.4), 1.3, 1.3), false, 0.95);
    }
  }
  gearLine(o, path(cluster, saddle), 1.05);
  gearFill(o, `M${f(saddle.x - 3.2)} ${f(saddle.y - 0.2)}Q${f(saddle.x - 0.6)} ${f(saddle.y - 1.3)} ${f(saddle.x + 2.6)} ${f(saddle.y - 0.5)}L${f(saddle.x + 2.4)} ${f(saddle.y + 0.35)}Q${f(saddle.x - 0.4)} ${f(saddle.y + 0.5)} ${f(saddle.x - 3.2)} ${f(saddle.y - 0.2)}Z`);
  // Vorbau + Lenker
  if (road) {
    const s = add(headTop, 2.2, -0.1);
    gearLine(o, path(headTop, s), 1.15);
    gearLine(o, `M${f(s.x)} ${f(s.y)}L${f(s.x + 0.8)} ${f(s.y)}Q${f(s.x + 2.5)} ${f(s.y)} ${f(s.x + 2.5)} ${f(s.y + 1.6)}Q${f(s.x + 2.5)} ${f(s.y + 3)} ${f(s.x + 0.9)} ${f(s.y + 3)}`, 1.1);
    if (O.tt) gearLine(o, path(add(headTop, 0.2, 0), pad, add(pad, 5.4, -0.3)), 1.0);
  } else if (mtb) {
    const s = add(headTop, 1.6, -0.6);
    gearLine(o, path(headTop, s), 1.4);
    gearLine(o, path(s, add(hand, 0.2, 0.2)), 1.3);
  } else {
    const s = add(headTop, 0.5, -2.0);
    gearLine(o, path(headTop, s), 1.15);
    gearLine(o, `M${f(s.x)} ${f(s.y)}Q${f(s.x + 0.6)} ${f(hand.y - 0.3)} ${f(hand.x + 0.2)} ${f(hand.y + 0.1)}`, 1.15);
  }
  gearLine(o, circle(bb, 2.3), 0.9);
  // Fahrer
  pack(o, hip, shoulder, lean);
  torso(o, hip, shoulder);
  head(o, shoulder, O.tt ? lean * 0.35 : lean * (road ? 0.55 : 0.75), O.hat);
  arm(o, shoulder, elbow, hand, false);
  const nf = foot(th);
  leg(o, hip, nf.ankle, nf.pitch, false);
  gearLine(o, path(bb, nf.pd), 1.25);
  gearFill(o, circle(bb, 0.7));
  return { shapes: o, rot: O.slope ?? 0, tf };
}

/* Ski --------------------------------------------------------------------------------------- */

function skier(p: number): Pose {
  const o: Out = [];
  const c = 0.5 - 0.5 * Math.cos(TAU * p); // Federn: 0 hoch, 1 tief
  // sportliche Hocke: Hüfte über den Füßen, Schienbein weit nach vorn, Oberkörper vorgebeugt (nicht „sitzen“)
  const hip = { x: 25.2 - 0.5 * c, y: 26.6 + 2.2 * c };
  const lean = 36 + 7 * c;
  const shoulder = at(hip, 10.6, 180 - lean);
  const near = { x: 27.4, y: G - 2.2 };
  const far = { x: 28.8, y: G - 2.6 };
  const armPose = (off: number) => {
    const elbow = at(shoulder, 5.5, 22 + 6 * c + off);
    const hand = at(elbow, 5.0, 78 + off);
    return { elbow, hand };
  };
  // Stockeinsatz: tief in der Hocke vorn im Schnee, beim Aufrichten schwingt der Stock nach hinten
  const plant = (hand: P, lag: number): P => {
    const k = 0.5 - 0.5 * Math.cos(TAU * (p - lag));
    return at(add(hand, 0, -1.2), 12 - 1.6 * k, 6 - 34 * (1 - k));
  };
  shadow(o, 27, 13);
  spray(o, p, 14);
  const fa = armPose(7);
  ski(o, far.x, far.y + 2.0, 12, 10, true);
  pole(o, fa.hand, plant(fa.hand, 0.15), true);
  arm(o, shoulder, fa.elbow, fa.hand, true);
  leg(o, hip, far, 0, true, true);
  torso(o, hip, shoulder);
  head(o, shoulder, lean * 0.5, 'skihelmet');
  ski(o, near.x, near.y + 2.0, 12, 10, false);
  leg(o, hip, near, 0, false, true);
  const na = armPose(0);
  arm(o, shoulder, na.elbow, na.hand, false);
  pole(o, na.hand, plant(na.hand, 0), false);
  return { shapes: o, rot: 9 };
}

/** feiner Schneestaub hinter den Ski */
function spray(o: Out, p: number, x0: number, k = 1) {
  for (let i = 0; i < 4; i++) {
    const t = (p * 2 + i / 4) % 1;
    gearFill(o, circle({ x: x0 - t * 9, y: G - 0.6 - t * 4 - (i % 2) * 0.8 }, 0.45 + t * 0.55), false, 0.28 * (1 - t) * k);
  }
}

/** Telemark: freie Ferse – je Schwung ein Ausfallschritt, das hintere Knie sinkt Richtung Ski, Ferse hoch; Wechsel dazwischen */
function telemarker(p: number): Pose {
  const o: Out = [];
  const split = Math.cos(TAU * p); // + = nahes Bein vorn
  const depth = Math.abs(split) ** 0.8; // tief im Schwung, beim Wechsel aufrecht
  const cx = 26;
  const hip = { x: cx - 0.6, y: 24.6 + 4.2 * depth };
  const lean = 14 + 6 * depth;
  const shoulder = at(hip, 10.8, 180 - lean);
  const foot = (rel: number) => {
    const trail = clamp01(-rel / 3.2);
    const pitch = 58 * trail;
    const toe = { x: cx + 1.4 + rel, y: G - 0.9 };
    const dir = { x: Math.cos(pitch * RAD), y: Math.sin(pitch * RAD) };
    return { toe, pitch, ankle: { x: toe.x - dir.x * 2.5 + dir.y * 0.7, y: toe.y - dir.y * 2.5 - dir.x * 1.2 } };
  };
  // Arme seitlich vorn zur Balance, Stock beim Wechsel gesetzt
  const armPose = (side: number) => {
    const a = 40 + 10 * side * split;
    const elbow = at(shoulder, 5.6, a);
    const hand = at(elbow, 5.0, a + 40);
    return { elbow, hand };
  };
  const plant = (hand: P, side: number): P => {
    const k = (1 - depth) * (side * Math.sin(TAU * p) > 0 ? 1 : 0.3);
    return at(add(hand, 0, -1.2), 11.5, 10 - 40 * (1 - k));
  };
  shadow(o, cx + 1, 13);
  spray(o, p, 13, depth);
  const ff = foot(-split * 3.4);
  const fa = armPose(-1);
  ski(o, ff.toe.x - 1, ff.toe.y + 0.9, 11, 9, true);
  pole(o, fa.hand, plant(fa.hand, -1), true);
  arm(o, shoulder, fa.elbow, fa.hand, true);
  leg(o, hip, ff.ankle, ff.pitch, true, true);
  torso(o, hip, shoulder);
  head(o, shoulder, lean * 0.8, 'beanie');
  const nf = foot(split * 3.4);
  ski(o, nf.toe.x - 1, nf.toe.y + 0.9, 11, 9, false);
  leg(o, hip, nf.ankle, nf.pitch, false, true);
  const na = armPose(1);
  arm(o, shoulder, na.elbow, na.hand, false);
  pole(o, na.hand, plant(na.hand, 1), false);
  return { shapes: o, rot: 9 };
}

function skitourer(p: number): Pose {
  const o: Out = [];
  const hx = 25;
  const lean = 22; // Hang −14° eingerechnet
  const hip = { x: hx, y: 24.4 - 0.35 * Math.cos(2 * TAU * p) };
  const shoulder = at(hip, 10.8, 180 - lean);
  const half = 5.6;
  // Ski gleiten nur vor und zurück; hinten hebt die Ferse von der Bindung ab
  const foot = (q: number) => {
    q = ((q % 1) + 1) % 1;
    const toeX = q < 0.5 ? hx + 2 + half - 4 * half * q : hx + 2 - half + 2 * half * smooth((q - 0.5) * 2);
    const glide = q < 0.5 ? 0 : 0.25 * Math.sin(Math.PI * (q - 0.5) * 2);
    const pitch = 26 * clamp01((hx + 1 - toeX) / half);
    const toe = { x: toeX, y: G - 0.9 - glide };
    const dir = { x: Math.cos(pitch * RAD), y: Math.sin(pitch * RAD) };
    return { toe, pitch, ankle: { x: toe.x - dir.x * 2.5 + dir.y * 0.7, y: toe.y - dir.y * 2.5 - dir.x * 1.2 } };
  };
  const swing = Math.cos(TAU * p);
  const armPose = (side: number) => {
    const a = -22 * side * swing + 6;
    const elbow = at(shoulder, 5.6, a);
    const hand = at(elbow, 5.2, a + 38);
    return { elbow, hand };
  };
  // Schneehang, dahinter Gipfel und Fichten (Nutzer 30.12.: „Skitour auch gerne mit Berg“)
  const snow = (x: number) => 41.3 - (x - 28) * Math.tan(14 * RAD);
  peaksAbove(o, 4 * half * TC * 0.14, 0.16, snow);
  firsOn(o, 4 * half * TC * 0.4, (x) => snow(x) + 0.8);
  scene(o, { d: `M-20 ${f(snow(-20))}L80 ${f(snow(80))}L80 120L-20 120Z`, fill: true, o: 0.2, bg: true });
  // Icon: Hang mit Gipfel als Fläche, dafür nur ein Ski und ein Stock
  if (ICON) scene(o, { d: 'M9.4 51.2Q8.2 51.2 9.2 50.4L12 48.7L44.6 40.6L49.8 26.6Q50.4 25.4 51.1 26.6L53.2 31.4L54.4 30.2Q55.1 29.7 55.3 30.6L59 50Q59.1 51.2 58 51.2Z', fill: true, bg: true, ic: true });
  const ff = foot(p + 0.5);
  const fa = armPose(-1);
  if (!ICON) {
    ski(o, ff.toe.x - 1, ff.toe.y + 0.9, 9, 8, true);
    pole(o, fa.hand, { x: fa.hand.x - 1.2, y: G }, true);
    arm(o, shoulder, fa.elbow, fa.hand, true);
  }
  leg(o, hip, ff.ankle, ff.pitch, !ICON, true);
  pack(o, hip, shoulder, lean);
  torso(o, hip, shoulder);
  head(o, shoulder, lean * 0.8, 'beanie');
  const nf = foot(p);
  ski(o, nf.toe.x - 1, nf.toe.y + 0.9, 9, 8, false);
  leg(o, hip, nf.ankle, nf.pitch, false, true);
  // Icon: Arm vorn, Stock frei neben dem Bein
  const ie = at(shoulder, 5.6, 40);
  const na = ICON ? { elbow: ie, hand: at(ie, 5.2, 88) } : armPose(1);
  arm(o, shoulder, na.elbow, na.hand, false);
  pole(o, na.hand, { x: na.hand.x - (ICON ? 0.4 : 1.2), y: G - (ICON ? 2 : 0) }, false);
  return { shapes: o, rot: -14 };
}

/* Langlauf ------------------------------------------------------------------------------------ */

/** Langlauf-Ski: lang und schmal, kleine Schaufel; Bindung (Schuhspitze) bei b, hinten um `tail` Grad angehoben (Drehpunkt Bindung) */
function nordicSki(o: Out, b: P, tail: number, far: boolean) {
  // Icon: kürzer (sonst wird die Figur im Quadrat klein)
  const back = ICON ? 9.5 : 13.5;
  const front = ICON ? 8.5 : 12;
  const r = tail * RAD;
  const end = { x: b.x - back * Math.cos(r), y: b.y - back * Math.sin(r) };
  const tip = { x: b.x + front, y: b.y };
  gearLine(o, `M${f(end.x)} ${f(end.y)}L${f(b.x)} ${f(b.y)}L${f(tip.x)} ${f(tip.y)}Q${f(tip.x + 2)} ${f(tip.y)} ${f(tip.x + 2.4)} ${f(tip.y - 1.4)}`, 1.0, far);
}

/**
 * Klassischer Diagonalschritt: ein Bein gleitet vorn auf dem flachen Ski, das andere stößt sich hinten ab (Ferse hebt sich,
 * Skiende kommt kurz hoch); der Arm der Gegenseite setzt vorn den Stock schräg nach hinten ein und schiebt bis hinter die
 * Hüfte durch, der Stock bleibt dabei im Schnee stehen (Körper fährt an ihm vorbei). Oberkörper vorgebeugt, Hüfte federt.
 */
function nordicSkier(p: number): Pose {
  const o: Out = [];
  const hx = 24.5;
  const A = ICON ? 7.6 : 6.6; // halbe Schrittweite (Icon: weiter, klares V)
  const V = 4 * A; // Boden je Zyklus im Bild
  // tiefste Hüfte beim Abstoß, höchste beim Gleiten auf einem Bein
  const hip = { x: hx, y: 24.2 + 0.7 * Math.cos(2 * TAU * p) };
  const lean = 30 + 4 * Math.sin(2 * TAU * p + 0.6);
  const shoulder = at(hip, 10.8, 180 - lean);
  /** Bein: s = +1 ganz vorn (gleitet), −1 ganz hinten (Abstoß) */
  const foot = (q: number) => {
    const s = Math.cos(TAU * q);
    const back = clamp01((-s - 0.15) / 0.85);
    // vorschwingen: Fuß minimal angehoben
    const rise = Math.sin(TAU * q) > 0 ? 0 : 0.35 * Math.max(0, -Math.sin(TAU * q)) * (1 - back);
    const toe = { x: hx + 2.2 + A * s, y: G - 0.9 - rise };
    const pitch = 44 * back ** 1.3; // Ferse hoch, Schuh rollt über die Spitze
    const dir = { x: Math.cos(pitch * RAD), y: Math.sin(pitch * RAD) };
    return { toe, pitch, tail: 9 * back ** 2, ankle: { x: toe.x - dir.x * 2.5 + dir.y * 0.7, y: toe.y - dir.y * 2.5 - dir.x * 1.2 } };
  };
  /** Arm mit Stock; u = 0 Stockeinsatz vorn, bis 0.5 durchschieben, dann zurückschwingen. Arm schwingt wie ein Pendel
   *  (Nutzer 25.11.: „runder, nicht so abgehakt“ – vorher hielt er an beiden Enden kurz an). */
  // Langlaufstock reicht bis zur Achsel (viel länger als beim Alpinski)
  const L = 24.5;
  const REL = 0.5;
  const armOf = (u: number) => {
    const fwd = Math.cos(TAU * frac(u));
    const a = 8 + 52 * fwd; // Schulterwinkel: vorn ~60° (Hand auf Brusthöhe), hinten ~−44° (Arm gestreckt)
    const elbow = at(shoulder, 5.5, a);
    const hand = at(elbow, 5.2, a + 18 * (1 + fwd)); // Ellbogen vorn gebeugt, hinten gestreckt – fließend
    return { elbow, hand };
  };
  // Stock immer gleich lang: beim Durchschieben sitzt die Spitze am Boden eine Stocklänge schräg hinter der Hand, beim
  // Vorschwingen drehen Winkel ohne Sprung vom Loslassen zum nächsten Einsatz (Nutzer 25.11.: Stöcke flogen nach hinten)
  const onGround = (hand: P): P => ({ x: hand.x - Math.sqrt(Math.max(0, L * L - (G - hand.y) ** 2)), y: G });
  const angTo = (hand: P, tip: P) => Math.atan2(tip.x - hand.x, tip.y - hand.y) / RAD;
  const h0 = armOf(0).hand;
  const plantAng = angTo(h0, onGround(h0));
  const hr = armOf(REL).hand;
  const relAng = angTo(hr, onGround(hr));
  const poleTip = (u: number, hand: P): P => {
    u = frac(u);
    if (u <= REL) return onGround(hand);
    const k = smooth((u - REL) / (1 - REL));
    // Spitze gleitet knapp über dem Schnee nach vorn (Stock bleibt gleich lang, keine Knicke am Boden)
    const lift = 1.6 * Math.sin(Math.PI * k);
    const low = -Math.acos(clamp01((G - lift - hand.y) / L)) / RAD;
    return at(hand, L, Math.min(relAng + (plantAng - relAng) * k, low));
  };
  scenes(o, V);
  if (O.scenes?.includes('flakes')) snowScene(o, 'flakes', V, hx, A);
  shadow(o, hx + 2, 13);
  // diagonal: nahes Bein vorn ↔ ferner Arm vorn
  const nearQ = p;
  const farQ = p + 0.5;
  const ff = foot(farQ);
  // ferner Arm setzt ein, wenn das nahe Bein vorn ist (p = 0), naher Arm eine halbe Runde später
  const farU = p;
  const nearU = p - 0.5;
  const fa = armOf(farU);
  // ferne Seite
  nordicSki(o, ff.toe, ff.tail, !ICON);
  // Icon: nur der eingesetzte Stock vorn (der hintere ragte weit aus dem Bild)
  if (!ICON) o.push({ d: path(add(fa.hand, 0, -1.1), poleTip(farU, fa.hand)), w: 0.75, gear: true, far: true, thin: true });
  arm(o, shoulder, fa.elbow, fa.hand, true);
  leg(o, hip, ff.ankle, ff.pitch, !ICON, true);
  // Körper
  torso(o, hip, shoulder);
  head(o, shoulder, lean * 0.75, O.hat);
  // nahe Seite
  const nf = foot(nearQ);
  nordicSki(o, nf.toe, nf.tail, false);
  leg(o, hip, nf.ankle, nf.pitch, false, true);
  const na = armOf(nearU);
  arm(o, shoulder, na.elbow, na.hand, false);
  o.push({ d: path(add(na.hand, 0, -1.1), poleTip(nearU, na.hand)), w: 0.85, gear: true, thin: true });
  return { shapes: o, rot: 0 };
}

/** Pose der Sportart zur Phase p (0…1); tc = fortlaufende Zeit in Zyklen für vorbeiziehende Szenen */
export function sportPose(m: Motion, p: number, tc = p): Pose {
  p = frac(p);
  O = STYLE[m];
  TC = tc;
  switch (m) {
    case 'run':
      return runner(p);
    case 'bike':
    case 'mtb':
    case 'road':
      return bike(p, m);
    case 'climb':
      return climber(p);
    case 'ski':
      return skier(p);
    case 'skitour':
      return skitourer(p);
    case 'telemark':
      return telemarker(p);
    case 'nordic':
      return nordicSkier(p);
    default:
      return walker(p);
  }
}

/** Formen fürs Icon: nur Figur + Ausrüstung (+ was `ic` markiert), ohne Szene und feine Details */
export function iconShapes(m: Motion): Pose {
  ICON = true;
  // Gehen: halber Schritt weiter → nahe Hand vorn, Stock schräg voraus
  const pose = sportPose(m, m === 'walk' || m === 'mountain' || m === 'snowshoe' ? REST[m] + 0.5 : REST[m]);
  ICON = false;
  return { ...pose, shapes: pose.shapes.filter((s) => s.ic || (!s.fixed && !s.bg && !s.detail && !(s.o != null && s.o < 0.3))) };
}
