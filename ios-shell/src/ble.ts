// Bluetooth-Sensoren für die Seite (Android, modules/ble-sensors): {type:'ble', op, kind?, id?} → window.__trekkingBle({ev, …}).
// op: status · scan (kind) · stop · connect (kind, id) · disconnect (kind). ev: status {state} · scan {on} · found {kind,id,name,rssi} ·
// state {kind,connected,name} · value {kind,bytes}. Die Seite wertet die Rohbytes selbst aus (app/src/lib/sensorParse.ts); die App merkt sich
// nur den letzten Puls/die letzte Leistung, damit Standorte bei gesperrtem Bildschirm sie mitbekommen (coords.hr / coords.pw, src/location.ts).
import { PermissionsAndroid, Platform } from 'react-native';
import { bleSensors, type BleKind } from '../modules/ble-sensors';
import { bytesView, parseHr, parsePower } from '../../app/src/lib/sensorParse';

export const bleOk = () => !!bleSensors;

const FRESH = 5000;
let hr: { v: number; at: number } | null = null;
let watts: [number, number][] = [];
let send: ((ev: Record<string, unknown>) => void) | null = null;
let listening = false;

const isKind = (k: unknown): k is BleKind => k === 'power' || k === 'hr';

/** Rechte: ab Android 12 „Geräte in der Nähe“, davor braucht die Suche den Standort (hat die App schon) */
async function allow(): Promise<boolean> {
  if (Number(Platform.Version) < 31) return true;
  const need = ['android.permission.BLUETOOTH_SCAN', 'android.permission.BLUETOOTH_CONNECT'] as const;
  const r = await PermissionsAndroid.requestMultiple([...need] as never).catch(() => null);
  return !!r && need.every((p) => (r as Record<string, string>)[p] === 'granted');
}

function listen() {
  const b = bleSensors;
  if (!b || listening) return;
  listening = true;
  b.addListener('onFound', (e) => send?.({ ev: 'found', ...e }));
  b.addListener('onScan', (e) => send?.({ ev: 'scan', on: e.on }));
  b.addListener('onState', (e) => {
    if (!e.connected) e.kind === 'hr' ? (hr = null) : (watts = []);
    send?.({ ev: 'state', ...e });
  });
  b.addListener('onValue', (e) => {
    const now = Date.now();
    if (e.kind === 'hr') {
      const v = bytesView(e.bytes, 2);
      if (v) hr = { v: parseHr(v), at: now };
    } else {
      const v = bytesView(e.bytes, 4);
      if (v) watts = [...watts.filter(([t]) => now - t < 3000), [now, parsePower(v).watts]];
    }
    send?.({ ev: 'value', kind: e.kind, bytes: e.bytes });
  });
}

export async function ble(m: Record<string, unknown>, inject: (js: string) => void) {
  const b = bleSensors;
  if (!b) return;
  send = (ev) => inject(`window.__trekkingBle && window.__trekkingBle(${JSON.stringify(ev)})`);
  listen();
  const kind = isKind(m.kind) ? m.kind : null;
  switch (m.op) {
    case 'status':
      send({ ev: 'status', state: b.state() });
      break;
    case 'scan':
      if (!kind) break;
      await allow();
      send({ ev: 'status', state: b.state() });
      if (b.state() === 'ok') b.scan(kind);
      break;
    case 'stop':
      b.stopScan();
      break;
    case 'connect':
      if (kind && typeof m.id === 'string' && /^[0-9A-F:]{17}$/i.test(m.id)) b.connect(kind, m.id);
      break;
    case 'disconnect':
      if (kind) b.disconnect(kind);
      break;
  }
}

/** letzter Puls / Leistung (Schnitt 3 s) zum Standort – nur frische Werte */
export function sensorsAt(time: number): { hr?: number; pw?: number } {
  const out: { hr?: number; pw?: number } = {};
  if (hr && Math.abs(time - hr.at) < FRESH) out.hr = hr.v;
  const w = watts.filter(([t]) => Math.abs(time - t) <= 3000);
  if (w.length) out.pw = Math.round(w.reduce((a, [, v]) => a + v, 0) / w.length);
  return out;
}
