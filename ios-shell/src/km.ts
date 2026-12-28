// Kilometer-Ansage bei gesperrtem Bildschirm (Laufen/Wandern): die Web-App schickt nach jedem Punkt ihren Stand ({type:'km'}), hier wird im
// Hintergrund mit derselben Rechnung weitergezählt (GPS-Filter app/src/lib/trackFilter.ts, Zähler app/src/lib/kmVoice.ts). Nach dem Entsperren
// spielt die Web-App die Punkte ohne Ansagen nach und kommt auf denselben Stand.
// Genauso Strecke und Auf-/Abstieg für die Live-Aktivität (src/activity.ts; Höhe wie tracking.ts: Schwelle 5 m ab `eleRef`).
import { kmStep, type KmState } from '../../app/src/lib/kmVoice';
import type { Sport } from '../../app/src/lib/sport';
import { speedForFilter, trackStep, type Kf } from '../../app/src/lib/trackFilter';
import { surelyMoving } from '../../app/src/lib/moving';
import { eleJump, type EleFix } from '../../app/src/lib/liveEle';
import { restWait, waitStep, type MoveWait, type WaitFix } from '../../app/src/lib/moveWait';
import { activityMoving, activityStats } from './activity';
import type { ArriveGate } from '../../app/src/lib/arriveGate';
import { clearDark, darkPaused, darkPoint } from './dark';
import { sayInBackground, setAlong, setGate, type AlongMsg } from './guide';
import { clearLap, lapPause, setLap, type LapMsg } from './laps';
import type { Loc } from './location';

type Last = { lat: number; lng: number; time: number; /** Höhe (Seiten ab 28.12.) */ ele?: number };
type Stats = { distance: number; up: number; down: number; eleRef: number | null; speed?: number | null };
/** `stats` fehlt bei Web-Ständen vor dem 28.11. */
export type KmMsg = { on: boolean; en: boolean; sport: Sport; state: KmState; kf: Kf | null; last: Last; stats?: Stats; /** Rundtour: Stand der Runden (src/laps.ts) */ lap?: LapMsg | null; /** Durchgänge am Ziel */ gate?: ArriveGate | null; approach?: boolean; along?: AlongMsg | null; /** noch nicht losgegangen bzw. lange Rast (app lib/moveWait) */ wait?: MoveWait | null };

const ELE_THRESHOLD = 5;
let km: (Omit<KmMsg, 'kf' | 'stats' | 'lap' | 'gate' | 'approach' | 'along'> & { kf: Kf | undefined; stats: Stats | null }) | null = null;
/** letzte Höhe: Sprung der Quelle (Vordergrund Meereshöhe, Hintergrund Ellipsoid) ist kein Anstieg */
let lastEle: EleFix | null = null;
let paused = false;
/** zuletzt klar in Bewegung ohne Punkt (schwaches GPS) */
let moveAt = 0;

/** Tour pausiert (nav-Telegramm): im Hintergrund nichts zählen – wie die Web-App */
export function kmPaused(p: boolean) {
  paused = p;
  lapPause(p);
  darkPaused(p);
}

/** Stand aus der Web-App (nur übernehmen, wenn er nicht älter ist als der hier weitergezählte) */
export function setKm(m: KmMsg) {
  setLap(m?.lap);
  if (m && 'gate' in m) setGate(m.gate, !!m.approach);
  setAlong(m?.along);
  if (!m?.state || !m.last) return;
  if (km && km.last.time > m.last.time) return;
  moveAt = 0;
  km = { ...m, kf: m.kf ?? undefined, stats: m.stats ? { ...m.stats } : null };
  lastEle = km.stats?.eleRef != null ? { ...km.last, ele: km.stats.eleRef } : null;
  if (km.stats) darkPoint(km.last, km.last.ele, km.stats.distance);
  if (km.stats) activityStats({ ...km.stats, moving: km.state.sum + km.state.ms, last: km.last.time, speed: km.stats.speed });
}

/** Tour zu Ende */
export function clearKm() {
  km = null;
  lastEle = null;
  clearLap();
  clearDark();
}

/** Punkt im Hintergrund (Bildschirm aus bzw. App nicht offen) */
export function kmBackground(l: Loc) {
  const k = km;
  if (!k || paused || l.timestamp <= k.last.time) return;
  const fix = { lat: l.coords.latitude, lng: l.coords.longitude, time: l.timestamp, accuracy: l.coords.accuracy, speed: speedForFilter(l.coords.speed, null), heading: l.coords.heading };
  const wfix: WaitFix = { ...fix, ele: l.coords.altitude };
  const w0 = k.wait ?? restWait(k.last, Math.max(k.last.time, moveAt), wfix);
  if (!w0) return count(k, wfix, l.coords.speed);
  const w = waitStep(w0, wfix, k.sport);
  k.wait = w.go ? null : w.wait;
  if (!w.go) return;
  // losgegangen: ab dort weiterzählen, die gemerkten Messungen nachtragen
  const a = w.go[0], start = { lat: a.lat, lng: a.lng, time: a.time };
  k.state = kmStep(k.state, k.state.sum || k.state.ms ? k.last : undefined, start, 0, k.sport).s;
  k.last = start;
  k.kf = undefined;
  for (const f of w.go.slice(1)) count(k, f, f === w.go[w.go.length - 1] ? l.coords.speed : f.speed);
}

function count(k: NonNullable<typeof km>, fix: WaitFix, gps: number | null | undefined) {
  const st = trackStep(k.kf, k.last, fix, k.sport);
  if (st) k.kf = st.kf;
  if (!st?.at) {
    if (surelyMoving(fix.speed, k.sport)) {
      moveAt = fix.time;
      if (k.stats) activityMoving(fix.time, fix.speed!);
    }
    return;
  }
  const point = { lat: st.at.lat, lng: st.at.lng, time: fix.time };
  const dt = (fix.time - k.last.time) / 1000;
  const speed = gps != null && gps >= 0 ? gps : dt > 0 ? st.moved / dt : null;
  const r = kmStep(k.state, k.last, point, st.moved, k.sport);
  k.state = r.s;
  k.last = point;
  const s = k.stats;
  if (s) {
    s.distance += st.moved;
    const ele = fix.ele;
    if (ele != null) {
      const at = { time: fix.time, lat: fix.lat, lng: fix.lng, ele };
      if (s.eleRef == null) s.eleRef = ele;
      else if (lastEle) s.eleRef += eleJump(lastEle, at);
      lastEle = at;
      const diff = ele - s.eleRef;
      if (diff >= ELE_THRESHOLD) { s.up += diff; s.eleRef = ele; }
      else if (diff <= -ELE_THRESHOLD) { s.down -= diff; s.eleRef = ele; }
    }
    darkPoint(point, ele, s.distance);
    s.speed = speed;
    activityStats({ ...s, moving: r.s.sum + r.s.ms, last: point.time });
  }
  if (r.say && k.on) sayInBackground(k.en ? r.say.en : r.say.de, k.en);
}
