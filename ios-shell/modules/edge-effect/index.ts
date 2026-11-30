// iPhone (iOS 26): Schleier der WebView unter der Statusleiste und unten aus (modules/edge-effect, Nutzer 30.11.:
// heller Streifen oben über Karte und Kamerabild). Ältere App ohne Modul bzw. älteres iOS: nichts.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type EdgeEffect = { hide: () => Promise<number> };
const mod = Platform.OS === 'ios' ? requireOptionalNativeModule<EdgeEffect>('EdgeEffect') : null;

export function hideEdgeEffects() {
  mod?.hide().catch(() => {});
}
