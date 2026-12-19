// Android: Bluetooth-Sensoren (modules/ble-sensors) – Wattmesser und Pulsgurt/Uhr. iPhone/alte Apps: nichts.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type BleKind = 'power' | 'hr';
type Sub = { remove: () => void };
type Events = {
  onFound: { kind: BleKind; id: string; name: string; rssi: number };
  onScan: { on: boolean };
  onState: { kind: BleKind; connected: boolean; name: string };
  onValue: { kind: BleKind; bytes: number[] };
};
type BleSensors = {
  state: () => 'ok' | 'off' | 'denied' | 'missing';
  scan: (kind: BleKind) => void;
  stopScan: () => void;
  connect: (kind: BleKind, id: string) => void;
  disconnect: (kind: BleKind) => void;
  addListener: <E extends keyof Events>(e: E, cb: (ev: Events[E]) => void) => Sub;
};
export const bleSensors = Platform.OS === 'android' ? requireOptionalNativeModule<BleSensors>('BleSensors') : null;
