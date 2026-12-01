// Android: Ortung am Handy aus/an während der Aufzeichnung sofort melden (auch gesperrt). Ältere App ohne Modul: nichts (App.tsx prüft dann alle 10 s im Vordergrund).
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type Sub = { remove: () => void };
type Mod = { start: () => void; stop: () => void; isOn: () => boolean; addListener: (e: 'onChange', cb: (ev: { on: boolean }) => void) => Sub };
const mod = Platform.OS === 'android' ? requireOptionalNativeModule<Mod>('GpsWatch') : null;

let sub: Sub | null = null;

export function watchGps(cb: ((on: boolean) => void) | null) {
  try {
    sub?.remove();
    sub = null;
    if (!mod) return;
    if (!cb) return mod.stop();
    sub = mod.addListener('onChange', (ev) => cb(!!ev.on));
    mod.start();
  } catch {
    // Modul fehlt/kaputt – Prüfung im Vordergrund reicht dann
  }
}
