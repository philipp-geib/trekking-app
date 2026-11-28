// Android: Gegenstück zur Live-Aktivität des iPhones – die Mitteilung der Aufzeichnung zeigt laufende Zeit, Werte, Figur bzw. Pfeil
// und Fortschritt (ab Android 16 als „Live-Update“ oben angeheftet). Inhalt baut src/activity.ts.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type LiveNote = {
  /** Name der Hintergrund-Aufgabe (expo-location) – ihre Mitteilung wird ersetzt */
  task: string;
  title: string;
  text: string;
  sub?: string;
  /** Start der Aufzeichnung (ms): Android zählt die Zeit selbst weiter; pausiert → steht */
  startedAt?: number;
  pausedAt?: number | null;
  /** Bild (res/drawable-nodpi), Fortschritt 0…1, kurzer Text für die Statusleiste (Android 16) */
  image?: string;
  progress?: number | null;
  chip?: string;
  /** in der App gewählte Farbe: Kachel hinter Figur/Pfeil und Akzent */
  color?: string;
};

type Mod = { show: (n: LiveNote) => boolean };
const mod = Platform.OS === 'android' ? requireOptionalNativeModule<Mod>('LiveNote') : null;

export function showLiveNote(n: LiveNote) {
  try {
    return mod?.show(n) ?? false;
  } catch {
    // ältere App ohne Modul, Mitteilungen aus
    return false;
  }
}
