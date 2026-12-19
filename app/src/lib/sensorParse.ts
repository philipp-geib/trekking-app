// Messwerte der Bluetooth-Sensoren auswerten (rein, ohne Browser) – nutzt die Seite (lib/sensors) und die Android-App (ios-shell/src/ble.ts).

/** Cycling Power Measurement (0x2A63): Leistung in W, Kurbel-Umdrehungen für die Trittfrequenz. */
export function parsePower(v: DataView): { watts: number; crank?: { revs: number; time: number } } {
  const flags = v.getUint16(0, true);
  const watts = v.getInt16(2, true);
  let o = 4;
  if (flags & 0x01) o += 1; // Pedal-Balance
  if (flags & 0x04) o += 2; // aufsummiertes Drehmoment
  if (flags & 0x10) o += 6; // Rad-Umdrehungen
  if (flags & 0x20 && v.byteLength >= o + 4) return { watts, crank: { revs: v.getUint16(o, true), time: v.getUint16(o + 2, true) } };
  return { watts };
}

/** Heart Rate Measurement (0x2A37) */
export function parseHr(v: DataView): number {
  return v.getUint8(0) & 0x01 ? v.getUint16(1, true) : v.getUint8(1);
}

/** Trittfrequenz aus zwei Kurbel-Ereignissen (Zähler laufen über, Zeit in 1/1024 s). */
export function cadenceOf(a: { revs: number; time: number }, b: { revs: number; time: number }): number | null {
  const revs = (b.revs - a.revs + 65536) % 65536;
  const dt = ((b.time - a.time + 65536) % 65536) / 1024;
  if (dt <= 0 || revs > 10) return null;
  return (revs / dt) * 60;
}

/** Rohbytes aus der App → DataView; null bei Unsinn (zu kurz, keine Bytes) */
export function bytesView(bytes: unknown, min: number): DataView | null {
  if (!Array.isArray(bytes) || bytes.length < min || bytes.length > 64 || bytes.some((b) => !Number.isInteger(b) || b < 0 || b > 255)) return null;
  return new DataView(new Uint8Array(bytes as number[]).buffer);
}

/** Geräte der Suche: stärkstes Signal zuerst, jedes Gerät einmal (neuester Name/Empfang) */
export type Found = { id: string; name: string; rssi: number };
export function mergeFound(list: Found[], f: Found): Found[] {
  const old = list.find((x) => x.id === f.id);
  const next = [...list.filter((x) => x.id !== f.id), { ...f, name: f.name || old?.name || '' }];
  return next.sort((a, b) => b.rssi - a.rssi);
}
