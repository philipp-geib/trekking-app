// iPhone: alle Live-Aktivitäten beenden, auch verwaiste aus einem früheren App-Prozess (src/activity.ts).
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type LiveEnd = { endAll: (keep: string | null) => Promise<number> };
const mod = Platform.OS === 'ios' ? requireOptionalNativeModule<LiveEnd>('LiveEnd') : null;

/** Alle außer `keep` beenden (null = alle). Ältere IPA ohne Modul: nichts. */
export function endLiveActivities(keep: string | null = null) {
  mod?.endAll(keep).catch(() => undefined);
}
