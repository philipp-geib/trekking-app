// Standort für die Web-App: im Vordergrund ein normales Abo (Karte, Planer, Wetter), während einer Tour die Hintergrund-
// Aufzeichnung (iOS: blaue Anzeige oben, Android: Vordergrund-Dienst mit Mitteilung; läuft bei gesperrtem Bildschirm weiter). Punkte aus dem Hintergrund werden
// gesammelt (auch in einer Datei, falls die App neu startet) und nach dem Entsperren an die Web-App übergeben.
import { isEn } from './lang';
import { File, Paths } from 'expo-file-system';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { pressureAt, startBaro, stopBaro } from './baro';
import { sensorsAt } from './ble';
import { darkBackground, darkHost } from './dark';
import { guideStep } from './guide';
import { groupLiveBackground } from './groupLive';
import { inboxNote } from './inbox';
import { kmBackground } from './km';
import { coachStep, workoutBackground } from './workout';

export { TASK } from './task';
import { TASK } from './task';

darkHost({
  away: () => AppState.currentState !== 'active',
  note: (title, body) => void inboxNote({ id: 'dunkel', title, body, url: '/navigation' }).catch(() => undefined),
});

export type Loc = {
  timestamp: number;
  coords: { latitude: number; longitude: number; accuracy: number | null; altitude: number | null; altitudeAccuracy: number | null; heading: number | null; speed: number | null; pressure?: number | null; hr?: number; pw?: number };
};

const plain = (l: Location.LocationObject): Loc => ({
  timestamp: l.timestamp,
  coords: {
    latitude: l.coords.latitude,
    longitude: l.coords.longitude,
    accuracy: l.coords.accuracy,
    altitude: l.coords.altitude,
    altitudeAccuracy: l.coords.altitudeAccuracy,
    heading: l.coords.heading,
    speed: l.coords.speed,
    // Luftdruck (hPa) aus src/baro.ts – nur während einer Tour (Höhenmeter wie Strava)
    pressure: pressureAt(l.timestamp),
    // Puls/Leistung der Bluetooth-Sensoren (src/ble.ts), falls die Seite gerade schläft
    ...sensorsAt(l.timestamp),
  },
});

const store = new File(Paths.document, 'pending-locations.json');
const buffer: Loc[] = (() => {
  try {
    return store.exists ? (JSON.parse(store.textSync()) as Loc[]) : [];
  } catch {
    return [];
  }
})();
let unsaved = 0;
function save(force = false) {
  // im Hintergrund öfter sichern: beendet iOS die App, sind sonst bis zu 19 Punkte (~1–2 min Gehen) weg
  if (!force && ++unsaved < (AppState.currentState === 'active' ? 20 : 5)) return;
  unsaved = 0;
  try {
    if (!store.exists) store.create();
    store.write(JSON.stringify(buffer));
  } catch {
    /* nächster Versuch */
  }
}

/** Zeitpunkt des letzten Punkts der Aufzeichnung bzw. ob die Ortung beim (Neu-)Anmelden an war (reviveTour) */
let lastFix = 0;
let servicesOnAtStart = true;

/** Live-Weitergabe an die WebView (App.tsx); false = gerade nicht möglich → sammeln. */
let deliver: ((l: Loc) => boolean) | null = null;
export function setDeliver(fn: ((l: Loc) => boolean) | null) {
  deliver = fn;
}

/** Gesammelte Punkte abholen (nach dem Entsperren) – nur für alte Seiten ohne Quittung. */
export function takeBuffer(): Loc[] {
  const out = buffer.splice(0);
  save(true);
  return out;
}

/** Gesammelte Punkte ansehen, ohne sie herauszunehmen: erst die Quittung der Seite (`ackBuffer`) räumt sie weg.
 *  Nutzer 14.12.: iOS hatte die Seite während 27 min Pause beendet, beim Zurückholen gingen die Punkte an die tote Seite und waren weg (~8 min Gehen). */
export const peekBuffer = (): Loc[] => buffer.slice();

/** Seite hat alle Punkte bis einschließlich `upTo` übernommen. */
export function ackBuffer(upTo: number) {
  const keep = buffer.filter((l) => l.timestamp > upTo);
  if (keep.length === buffer.length) return;
  buffer.splice(0, buffer.length, ...keep);
  save(true);
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error || !data) return;
  if (data.locations.length) lastFix = Date.now();
  const active = AppState.currentState === 'active';
  if (!active) workoutBackground();
  for (const raw of data.locations) {
    const l = plain(raw);
    guideStep(l, !active);
    coachStep(l, !active);
    if (!active) kmBackground(l);
    if (active && !buffer.length && deliver?.(l)) continue;
    buffer.push(l);
    save();
  }
  if (!active) darkBackground();
  // Gruppentour: Position selbst teilen, solange die Web-App schläft (abwarten, damit iOS die Anfrage nicht einfriert)
  const end = data.locations[data.locations.length - 1];
  if (!active && end) await groupLiveBackground(plain(end));
});

export type Permission = 'granted' | 'denied';

export async function foregroundPermission(): Promise<Permission> {
  const r = await Location.requestForegroundPermissionsAsync();
  return r.granted ? 'granted' : 'denied';
}

/** Vor dem Aufzeichnen (Seite fragt per {type:'geo', op:'ensure'}): Standort erlaubt und Ortung an? Android zeigt bei ausgeschalteter
 *  Ortung den Systemdialog „Standort aktivieren“ (Nutzer 1.12.: „muss direkt aus der App angeschaltet werden können“); abgelehnt = 'off'.
 *  iPhone kann die Ortung nicht selbst einschalten → 'off', die Seite sagt wo. */
export async function ensureLocation(): Promise<'ok' | 'denied' | 'off'> {
  if ((await foregroundPermission()) !== 'granted') return 'denied';
  if (await servicesEnabled()) return 'ok';
  if (Platform.OS !== 'android') return 'off';
  try {
    await Location.enableNetworkProviderAsync();
  } catch {
    return 'off';
  }
  return (await servicesEnabled()) ? 'ok' : 'off';
}

/** Ortung am Handy an? (im Zweifel ja) */
export const gpsOn = () => servicesEnabled();

const servicesEnabled = () =>
  Location.getProviderStatusAsync()
    .then((s) => s.locationServicesEnabled)
    .catch(() => true);

/** Aufzeichnung im Hintergrund an (false = Standort gar nicht erlaubt).
 *  „Beim Verwenden der App“ reicht auf beiden Systemen (Nutzer 1.12.: „es muss immer aufgezeichnet werden“): iPhone zeichnet weiter, weil die
 *  Aufzeichnung im Vordergrund startet (Hintergrund-Modus location, allowsBackgroundLocationUpdates, blaue Anzeige – expo-location prüft nur die
 *  Vordergrund-Erlaubnis); Android über den Vordergrund-Dienst. Früher verlangte das iPhone „Immer“ und stoppte sonst beim Sperren.
 *  Meldet immer neu an (auch wenn schon gestartet): expo-location fordert auf Android bei ausgeschalteter Ortung **nie** Standorte an
 *  (LocationTaskConsumer.startLocationUpdates bricht still ab) – erneutes Anmelden startet die Anforderung neu (setOptions). */
export async function startTour(): Promise<boolean> {
  if ((await foregroundPermission()) !== 'granted') return false;
  servicesOnAtStart = await servicesEnabled();
  await startBaro();
  // Highest = iPhone kCLLocationAccuracyBest (BestForNavigation nimmt zusätzlich Sensoren dazu, laut Apple nur fürs Gerät am Ladekabel – Akku);
  // Android: beide = hohe Genauigkeit (GPS)
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.Highest,
    distanceInterval: 5,
    activityType: Location.ActivityType.Fitness,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    // Android: Aufzeichnung als Vordergrund-Dienst mit dauerhafter Mitteilung (sonst stoppt Android sie im Hintergrund)
    foregroundService: {
      notificationTitle: isEn() ? 'TREKKING is recording' : 'TREKKING zeichnet auf',
      notificationBody: isEn() ? 'Your tour is recorded even with the screen locked.' : 'Deine Tour wird auch bei gesperrtem Bildschirm aufgezeichnet.',
      notificationColor: '#438482',
      killServiceOnDestroy: false,
    },
  });
  return true;
}

/** Android, App vorn, Tour läuft: Ortung war beim Anmelden aus (oder ging zwischendurch aus) und ist jetzt an, aber es kam seitdem kein
 *  Punkt → neu anmelden. Sonst blieb die Aufzeichnung stumm, auch beim Telefonieren/Sperren (Nutzer 1.12.: „GPS bewegt sich nicht richtig“). */
export async function reviveTour(): Promise<void> {
  if (Platform.OS !== 'android' || AppState.currentState !== 'active') return;
  if (!(await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false))) return;
  const on = await servicesEnabled();
  if (!on) {
    servicesOnAtStart = false;
    return;
  }
  if (servicesOnAtStart) return;
  if (Date.now() - lastFix < 15_000) {
    servicesOnAtStart = true;
    return;
  }
  await startTour().catch(() => false);
}

export async function stopTour() {
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(TASK);
  stopBaro();
  save(true);
}

/** Normales Standort-Abo (App offen, keine Tour bzw. ohne „Immer“-Erlaubnis). */
let watch: Location.LocationSubscription | null = null;
let starting = false;
let wanted = false;
export async function setWatch(on: boolean, cb: (l: Loc) => void, onDenied: () => void) {
  wanted = on;
  if (!on) {
    watch?.remove();
    watch = null;
    return;
  }
  if (watch || starting) return;
  starting = true;
  try {
    if ((await foregroundPermission()) !== 'granted') return onDenied();
    // mayShowUserSettingsDialog: false – sonst prüft Android bei ausgeschalteter „Google-Standortgenauigkeit“ erst die Einstellungen (Dialog);
    // abgelehnt oder ohne Netz nicht prüfbar → GPS startete nie (Nutzer 28.11.: „kein GPS in den Bergen“). GPS allein reicht.
    const w = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Highest, distanceInterval: 3, mayShowUserSettingsDialog: false },
      (l) => cb(plain(l)),
    );
    // während des Startens abbestellt (Seite weg, App im Hintergrund) → gleich wieder aus, sonst lief GPS weiter
    if (wanted) watch = w;
    else w.remove();
  } finally {
    starting = false;
  }
}

/** Einzelner Standort. null = nicht erlaubt; wirft 'off' (Ortung am Handy aus), 'coarse' (Android: Standortgenauigkeit aus – drinnen
 *  dann kein Fix, nur GPS) bzw. 'nofix' (noch kein GPS-Signal). Läuft schon eine Abfrage, warten alle darauf – die Seite fragt alle 5 s nach.
 *  Höchstens 20 s: getCurrentPosition wartet ohne Fix sonst endlos, die Seite zeigte dann nur „Warte auf GPS-Signal …“ (Nutzer 30.11.). */
let once: Promise<Loc | null> | null = null;
export function currentPosition(): Promise<Loc | null> {
  once ??= (async () => {
    if ((await foregroundPermission()) !== 'granted') return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 60_000 }).catch(() => null);
    if (last) return plain(last);
    try {
      const fix = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false });
      return plain(await Promise.race([fix, new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 20_000))]));
    } catch {
      const st = await Location.getProviderStatusAsync().catch(() => null);
      if (st && !st.locationServicesEnabled) throw new Error('off');
      if (Platform.OS === 'android' && st?.networkAvailable === false) throw new Error('coarse');
      throw new Error('nofix');
    }
  })().finally(() => (once = null));
  return once;
}

/** Android: Systemdialog „Standortgenauigkeit verbessern“ (WLAN/Mobilfunk mitnutzen) – nur auf Fingertipp der Seite. */
export async function improveAccuracy(): Promise<void> {
  if (Platform.OS === 'android') await Location.enableNetworkProviderAsync();
}
