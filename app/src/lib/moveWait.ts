// Wartet die Aufzeichnung auf Bewegung? (Nutzer 27.12.: „Aufzeichnen“ im Haus gedrückt, GPS sprang, Zeit lief und Meter kamen dazu – „quasi bei Autopause,
// nicht gestartet“.) Gilt vor dem Losgehen und nach langem Stehen (Hütte). Solange zählt nichts; erst wer sich wirklich vom Fleck bewegt, öffnet:
//   · Handy meldet einige Sekunden klares Tempo mit Richtung und man ist schon ein Stück weg, oder
//   · man ist deutlich weiter weg als der GPS-Fehler, und das bleibt so (Browser ohne Tempo).
// Die Messungen seit dem Losgehen sind gemerkt und werden nachgetragen – kein Meter, keine Sekunde geht verloren.
// Rein, mit Test; die Hülle (ios-shell/src/km.ts) rechnet gesperrt mit derselben Regel.
import { distance } from './geo';
import { restSpeed } from './moving';
import { MAX_TRACK_ACCURACY, type Fix } from './trackFilter';

export type WaitFix = Fix & { ele?: number | null };
export type MoveWait = {
  /** Ort, an dem man steht */
  a: WaitFix;
  /** Messungen seit man zuletzt dort war (die erste noch dort) */
  q: WaitFix[];
  /** Mittel der älteren Messungen: eine einzelne liegt oft selbst daneben */
  m?: { lat: number; lng: number; n: number };
  /** jüngste Messungen, noch nicht im Mittel (sonst zöge es einem Losgehenden hinterher) */
  h?: { lat: number; lng: number; time: number }[];
};

/** So lange (ms) ohne Bewegung, bis dieselbe Regel auch unterwegs gilt – vorher reicht die Auto-Pause */
export const REST_AFTER = 3 * 60_000;
/** weiter weg (m) ist kein Zittern mehr: Lücke (Bildschirm war gesperrt), nicht Rast */
const FAR = 150;
/** so weit (m) weg zählt ohne Tempo vom Handy als losgegangen, bei grobem GPS das 3-Fache der Genauigkeit */
const AWAY = 30;
/** … mit klarem Tempo reicht das */
const AWAY_GO = 15;
const GOING = 0.8;
/** Messungen, die höchstens gemerkt bleiben (ms) */
const KEEP = 180_000;
/** so alt (ms) muss eine Messung sein, bis sie ins Mittel des Orts eingeht; dichter als `EVERY` zählt nur eine */
const SETTLED = 45_000, EVERY = 3000;

const accOf = (f: Fix) => Math.max(5, f.accuracy ?? 10);
const goes = (f: Fix, sport?: string) => f.speed != null && f.speed >= Math.max(GOING, restSpeed(sport)) && f.heading != null && Number.isFinite(f.heading) && f.heading >= 0;
const stands = (f: Fix) => f.speed != null && f.speed >= 0 && f.speed < 0.4;
/** schneller (m/s) kommt man ohne gemeldetes Tempo nicht in Gang – dann ist es ein Sprung des GPS */
const jumpSpeed = (sport?: string) => (sport === 'rad' || sport === 'mtb' || sport === 'rennrad' ? 8 : sport === 'laufen' ? 5 : 3);

const farSpeed = (sport?: string) => (['rad', 'mtb', 'rennrad'].includes(sport ?? '') ? 20 : ['ski', 'skitour', 'langlauf', 'telemark'].includes(sport ?? '') ? 40 : 7);

/** wie viele der letzten Messungen in Folge `ok` sind und über welche Zeit (ms) */
function tail(q: WaitFix[], ok: (f: WaitFix) => boolean): { n: number; ms: number } {
  let i = q.length;
  while (i > 0 && ok(q[i - 1])) i--;
  return { n: q.length - i, ms: i < q.length ? q[q.length - 1].time - q[i].time : 0 };
}

/** Ort nachführen: Mittel der Messungen, die älter als `SETTLED` sind */
function place(w: MoveWait, fix: WaitFix): MoveWait {
  let h = w.h ?? [], m = w.m;
  if (!h.length || fix.time - h[h.length - 1].time >= EVERY) h = [...h, { lat: fix.lat, lng: fix.lng, time: fix.time }];
  while (h.length && fix.time - h[0].time > SETTLED) {
    const p = h[0], n = Math.min(60, (m?.n ?? 0) + 1);
    m = m ? { lat: m.lat + (p.lat - m.lat) / n, lng: m.lng + (p.lng - m.lng) / n, n } : { lat: p.lat, lng: p.lng, n };
    h = h.slice(1);
  }
  return { ...w, a: m && m.n >= 5 ? { ...w.a, lat: m.lat, lng: m.lng } : w.a, m, h };
}

/** Nächste Messung. `go` = losgegangen: Ort und Zeit des Losgehens, dann alle Messungen seitdem (letzte = `fix`). */
export function waitStep(w: MoveWait | undefined, fix: WaitFix, sport?: string): { wait: MoveWait; go: WaitFix[] | null } {
  const fresh = { wait: { a: fix, q: [fix] }, go: null };
  if (fix.accuracy != null && fix.accuracy > MAX_TRACK_ACCURACY) return { wait: w ?? fresh.wait, go: null };
  if (!w || (w.a.accuracy ?? 10) > MAX_TRACK_ACCURACY) return fresh;
  const last = w.q[w.q.length - 1];
  if (fix.time <= last.time) return { wait: w, go: null };
  const acc = accOf(fix), dt = (fix.time - last.time) / 1000, moving = goes(fix, sport);
  // nach einer Lücke viel weiter weg, als man in der Zeit kommt (Auto, Bahn): dort neu warten
  if (dt >= 30 && distance(last, fix) / dt > farSpeed(sport)) return fresh;
  if (!moving) {
    // Sprung (anderes Zimmer, erster grober Standort) → dort weiter warten
    if (dt < 30 && distance(last, fix) > jumpSpeed(sport) * dt + Math.max(acc, accOf(last))) return fresh;
    // klar genauer als der bisherige Ort: der gilt
    if (acc < accOf(w.a) * 0.8 && distance(w.a, fix) <= accOf(w.a)) return fresh;
  }
  w = place(w, fix);
  const at = w.a, d = distance(at, fix);
  if (d <= Math.max(8, acc * 0.5)) return { wait: { ...w, q: [fix] }, go: null };
  const q = [...w.q.filter((f) => f.time >= fix.time - KEEP), fix];
  const from = (f: Fix) => distance(at, f);
  const away = tail(q, (f) => from(f) >= Math.max(AWAY, 3 * accOf(f)));
  const run = tail(q, (f) => goes(f, sport));
  const byWay = !stands(fix) && (d > FAR ? away.n >= 2 : away.n >= 3 && away.ms >= 8000);
  const bySpeed = run.n >= 4 && run.ms >= 4000 && acc <= 30 && d >= Math.max(AWAY_GO, acc);
  if (byWay || bySpeed) return { wait: { ...w, q }, go: [{ ...at, time: q[0].time, ele: q[0].ele }, ...q.slice(1)] };
  // steht schon länger woanders als gedacht → neuer Ort
  if (away.n && tail(q, stands).ms >= 60_000) return fresh;
  return { wait: { ...w, q }, go: null };
}

/** Rast unterwegs: seit `REST_AFTER` nicht vom Fleck → ab hier warten. `last` = letzter Punkt, `moved` = zuletzt in Bewegung (ms). */
export function restWait(last: { lat: number; lng: number; acc?: number }, moved: number, fix: WaitFix): MoveWait | undefined {
  if (fix.time - moved < REST_AFTER || distance(last, fix) > FAR) return undefined;
  const a = { lat: last.lat, lng: last.lng, accuracy: last.acc ?? 10, time: fix.time - 1 };
  return { a, q: [a] };
}
