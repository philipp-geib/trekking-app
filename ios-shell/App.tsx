// TREKKING für iPhone und Android: die Web-App (app.my-trekking.de) in einer WebView. Nativ dazu: Standort, Aufzeichnung und
// Sprachansagen bei gesperrtem Bildschirm, Kamera-Fotos in die Mediathek (src/photos.ts), Google-Anmeldung im Browser-Fenster, Hinweis vor dem Ablauf (nur iPhone/SideStore).
// Android: randlos – Ränder gehen per Brücke an die Seite (lib/webSafeArea.ts), Zurück-Taste = Zurück in der WebView,
// während einer Tour über dem Sperrbildschirm (modules/lock-screen). iPhone: App-Symbol nach Farbe + Darstellung (modules/app-icon).
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import { StatusBar, type StatusBarStyle } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Appearance, AppState, BackHandler, KeyboardAvoidingView, Linking, PermissionsAndroid, Platform, Pressable, StatusBar as RNStatusBar, StyleSheet, Text, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest, WebViewOpenWindowEvent } from 'react-native-webview/lib/WebViewTypes';

// Die Typen der WebView schneiden iOS/Android/Windows-Props zu „never“ – deshalb locker typisiert.
const Web = WebView as unknown as React.ComponentType<Record<string, unknown> & { ref?: React.Ref<WebView> }>;
import { bridge } from './src/bridge';
import { darkReport, onDark, setDark, type DarkMsg } from './src/dark';
import { checkExpiry, planExpiryNotes, setExpiryNotes } from './src/expiry';
import { isEn, setLang } from './src/lang';
import { deviceVoices, hush, sayFromPage, sayInBackground, setGuide, setNav, type NavMsg } from './src/guide';
import { guideReport, type GuideMsg } from './src/same';
import { clearGroupLive, setGroupLive } from './src/groupLive';
import { clearKm, kmPaused, setKm, type KmMsg } from './src/km';
import { clearWorkout, setWorkout, workoutPaused, type WorkoutMsg } from './src/workout';
import { Cover, saveCover, startCover } from './src/cover';
import { savePhoto } from './src/photos';
import { inboxBadge, inboxNote } from './src/inbox';
import { shareFile, shareText } from './src/files';
import { health, healthOk } from './src/health';
import { ble, bleOk } from './src/ble';
import { canInstall, installReady, prepare, selfUpdateOk, updateNow } from './src/selfUpdate';
import { currentPosition, ensureLocation, gpsOn, improveAccuracy, reviveTour, setDeliver, setWatch, startTour, stopTour, takeBuffer, peekBuffer, ackBuffer, type Loc } from './src/location';
import { setAppIcon } from './modules/app-icon';
import { showWhenLocked } from './modules/lock-screen';
import { watchGps } from './modules/gps-watch';
import { hideEdgeEffects } from './modules/edge-effect';

// bis zum Umzug trek-king.pages.dev (docs/claude/domain-umzug.md): alte Adresse lädt die Hülle nicht mehr (anderer Speicher),
// nur der App Link aus alten Code-Mails (target) und das SideStore-Update erkennen sie noch.
const HOME = 'https://app.my-trekking.de';
/** Adresse gehört zu TREKKING (genau dieser Ursprung – „…pages.dev.evil.tld“ fing mit HOME an und galt als eigene Seite) */
const inApp = (url: string) => url === HOME || (url.startsWith(HOME) && /^[/?#]/.test(url.charAt(HOME.length)));
/** Build-Nummer aus app.json (beim Bauen eingebettet) – höher als in /app/version.json = aktuell */
const BUILD = Number(Platform.OS === 'android' ? Constants.expoConfig?.android?.versionCode : Constants.expoConfig?.ios?.buildNumber) || 0;
const TEAL = '#438482';
/** Hintergrund bis die Seite da ist = Farbe ihres Startbilds (eigene Farbe/Nacht), von der Seite gemeldet und gemerkt */
const lookFile = new File(Paths.document, 'look.json');
const HEX = /^#[0-9a-f]{6}$/i;
type Look = { bg?: string; scheme?: Scheme };
type Scheme = 'light' | 'dark' | 'auto';
const look: Look = (() => {
  try {
    return lookFile.exists ? (JSON.parse(lookFile.textSync()) as Look) : {};
  } catch {
    return {};
  }
})();
const savedBg = look.bg && HEX.test(look.bg) ? look.bg : TEAL;
function saveLook(patch: Look) {
  Object.assign(look, patch);
  try {
    lookFile.write(JSON.stringify(look));
  } catch {
    // egal – nächster Start nimmt dann Teal/System
  }
}
function saveBg(bg: string) {
  if (HEX.test(bg) && bg !== look.bg) saveLook({ bg });
}
/** Hell/Dunkel wie in TREKKING gewählt (Profil → Design), nicht wie das System: sonst meldet die WebView „dunkel“ bzw. dunkelt
 *  selbst ab, obwohl „Hell“ gewählt ist (Android, Nutzer 22./24.11.). Gemerkt, damit die WebView schon im richtigen Modus startet. */
function applyScheme(s: Scheme) {
  try {
    Appearance.setColorScheme(s === 'auto' ? 'unspecified' : s);
  } catch {
    // ältere Plattformen – egal
  }
}
if (look.scheme) applyScheme(look.scheme);
function setScheme(s: unknown) {
  if (s !== 'light' && s !== 'dark' && s !== 'auto') return;
  applyScheme(s);
  if (s !== look.scheme) saveLook({ scheme: s });
}
const ANDROID = Platform.OS === 'android';
/** Startbild, bis die Seite ihr eigenes zeigt (src/cover.tsx) */
const COVER = startCover(look.scheme === 'auto', Appearance.getColorScheme() === 'dark', look.bg);

/** Ränder (Statusleiste, Gestenleiste) in dp = CSS-Pixel der WebView */
function insets() {
  const i = initialWindowMetrics?.insets;
  return { top: Math.round(i?.top ?? RNStatusBar.currentHeight ?? 24), bottom: Math.round(i?.bottom ?? 0) };
}

/** Einladungs-/App-Link trekking://open?to=/pfad → Pfad innerhalb von TREKKING (sonst null) */
function target(url: string | null | undefined): string | null {
  // App Link (Android): Knopf „Direkt anmelden“ aus der Code-Mail
  const a = url?.match(/^https:\/\/(?:app\.my-trekking\.de|trek-king\.pages\.dev)(\/anmelden(?:\?[^#\\]*)?)$/);
  if (a) return a[1];
  const m = url?.match(/^trekking:\/\/open\?to=([^#]+)/);
  if (!m) return null;
  try {
    const to = decodeURIComponent(m[1]);
    // kein „//host“ und kein „/\\host“ (Browser lesen den Rückstrich wie einen Schrägstrich → fremde Seite in der App samt Brücke, Sicherheit 13.12.)
    return to.startsWith('/') && !to.startsWith('//') && !to.includes('\\') ? to : null;
  } catch {
    return null;
  }
}

/** Helle Schrift in der Statusleiste auf dunklen Farben */
function barFor(color: string | null): StatusBarStyle {
  const m = color?.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return 'dark';
  const n = parseInt(m[1], 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum < 150 ? 'light' : 'dark';
}

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <Shell />
    </SafeAreaProvider>
  );
}

function Shell() {
  const web = useRef<WebView>(null);
  const ready = useRef(false);
  const watchers = useRef(0);
  const recording = useRef(false);
  const background = useRef(false);
  const [bar, setBar] = useState<StatusBarStyle>('light');
  const [failed, setFailed] = useState(false);
  const [start, setStart] = useState<string | null>(null);
  const canBack = useRef(false);
  const wantUpdate = useRef(false);
  const BRIDGE = useMemo(() => bridge(Platform.OS, insets(), BUILD, selfUpdateOk(), healthOk(), bleOk()), []);
  // Ränder können sich ändern (3-Tasten- ↔ Gesten-Navigation, Start vor dem Anlegen des Fensters) → an die Seite (webSafeArea hört auf resize)
  const live = useSafeAreaInsets();
  const sendInsets = useCallback(() => {
    if (!ANDROID || !ready.current) return;
    const i = { top: Math.round(live.top), bottom: Math.round(live.bottom) };
    web.current?.injectJavaScript(
      `if (window.TREKKING_SHELL) { window.TREKKING_SHELL.insets = ${JSON.stringify(i)}; window.dispatchEvent(new Event('resize')); } true;`,
    );
  }, [live.top, live.bottom]);
  useEffect(sendInsets, [sendInsets]);

  // Android: Zurück-Taste geht in der Seite zurück, erst auf der Startseite schließt sie die App
  useEffect(() => {
    if (!ANDROID) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canBack.current) return false;
      web.current?.goBack();
      return true;
    });
    return () => sub.remove();
  }, []);

  const inject = useCallback((js: string) => web.current?.injectJavaScript(`${js};true;`), []);
  // letzter Standort: nach Neuladen der Seite bzw. vor „ready“ sofort nachliefern (natives Abo meldet erst nach ≥ 3 m Bewegung)
  const lastLoc = useRef<Loc | null>(null);
  const sendGeo = useCallback(
    (l: Loc) => {
      lastLoc.current = l;
      if (!ready.current) return false;
      inject(`window.__trekkingGeo && window.__trekkingGeo(${JSON.stringify(l)})`);
      return true;
    },
    [inject],
  );
  const denied = useCallback(() => inject(`window.__trekkingGeoError && window.__trekkingGeoError(1, 'Standort nicht erlaubt')`), [inject]);

  const watchRetry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Vordergrund-Abo nur, wenn die Seite Standort will und nicht schon die Tour-Aufzeichnung liefert. */
  const updateWatch = useCallback(() => {
    const want = AppState.currentState === 'active' && watchers.current > 0 && !(recording.current && background.current);
    clearTimeout(watchRetry.current);
    setWatch(want, (l) => void sendGeo(l), denied).catch(() => {
      // z. B. Ortung am Handy aus (Android) – sonst wartete die Seite still; in 15 s neuer Versuch (vorher erst beim Zurückholen)
      inject(`window.__trekkingGeoError && window.__trekkingGeoError(2, 'Ortung aus')`);
      watchRetry.current = setTimeout(() => updateWatchRef.current(), 15_000);
    });
  }, [sendGeo, denied, inject]);
  const updateWatchRef = useRef(updateWatch);
  updateWatchRef.current = updateWatch;

  /** Seite quittiert übernommene Punkte ({type:'replayed', upTo}) – sie meldet das mit {type:'ready', ack: true}. */
  const acks = useRef(false);
  /** Im Hintergrund gesammelte Punkte an die Seite (erst, wenn sie bereit ist). Mit Quittung bleiben sie im Puffer, bis die Seite sie
   *  bestätigt: war die Seite tot (iOS beendet sie im Hintergrund, die App merkt es erst danach), kommen sie nach dem Neuladen bei „ready“
   *  noch einmal. Doppelte verwirft die Seite (älter als der letzte Punkt). */
  const flush = useCallback(() => {
    if (!ready.current) return;
    // schon angesagte Abfahrten: vor den Punkten, sonst sagt die Seite sie noch einmal
    const said = guideReport();
    if (said) inject(`window.__trekkingSaid && window.__trekkingSaid(${JSON.stringify(said.trip)}, ${JSON.stringify(said.said)}, ${JSON.stringify(said.first)}, ${said.round})`);
    darkReport(); // vor den Punkten: danach prüft die Seite wieder selbst
    const b = acks.current ? peekBuffer() : takeBuffer();
    if (b.length) inject(`window.__trekkingReplay && window.__trekkingReplay(${JSON.stringify(b)})`);
  }, [inject]);

  /** Seite tot oder eingefroren (Nutzer 26.11.: „lange nur die Farbe, hängt“)? Beim Zurückholen ein Lebenszeichen verlangen,
   *  ohne Antwort in 5 s neu laden. Nicht während einer Tour (die Seite verarbeitet dann evtl. gerade viele Hintergrund-Punkte). */
  const alive = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkAlive = useCallback(() => {
    if (!ready.current || recording.current || alive.current) return;
    alive.current = setTimeout(() => {
      alive.current = null;
      if (AppState.currentState === 'active' && !recording.current) web.current?.reload();
    }, 5000);
    inject(`window.ReactNativeWebView && window.ReactNativeWebView.postMessage('{"type":"pong"}')`);
  }, [inject]);
  const [covered, setCovered] = useState(true);
  const reload = useCallback(() => {
    ready.current = false;
    setCovered(true);
    web.current?.reload();
  }, []);

  /** Ortung während der Tour aus/an (Nutzer 1.12.: „Hinweis, wenn GPS ausgeht“): Ansage (auch gesperrt) + Hinweis der Seite mit „Einschalten“;
   *  wieder an → Aufzeichnung neu anmelden, falls nötig (src/location.ts reviveTour). */
  const gps = useRef(true);
  const gpsChanged = useCallback(
    (on: boolean) => {
      if (on === gps.current) return;
      gps.current = on;
      if (!recording.current) return;
      if (!on) sayInBackground(isEn() ? 'GPS is off. Recording is paused until GPS is back on.' : 'GPS ist aus. Die Aufzeichnung ist unterbrochen, bis GPS wieder an ist.', isEn());
      else void reviveTour();
      inject(`window.__trekkingGps && window.__trekkingGps(${on})`);
    },
    [inject],
  );
  const checkGps = useCallback(() => {
    if (ANDROID && recording.current) void gpsOn().then(gpsChanged);
  }, [gpsChanged]);

  useEffect(() => {
    setDeliver(sendGeo);
    onDark((id, run) => inject(`window.__trekkingDark && window.__trekkingDark(${JSON.stringify(id)}, ${JSON.stringify(run)})`));
    checkExpiry();
    planExpiryNotes();
    if (ANDROID && canInstall()) void prepare(BUILD);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        checkAlive();
        if (recording.current) {
          void reviveTour();
          // Seite war im Hintergrund – Hinweis „GPS aus“ jetzt zeigen
          if (!gps.current) inject(`window.__trekkingGps && window.__trekkingGps(false)`);
          checkGps();
        }
        flush();
        checkExpiry();
        planExpiryNotes();
        if (ANDROID && canInstall()) void prepare(BUILD);
        if (wantUpdate.current && canInstall()) {
          // vom Einstellungs-Bildschirm („Apps aus dieser Quelle installieren“) zurück
          wantUpdate.current = false;
          void updateNow(BUILD);
        }
      } else if (st === 'background' && ANDROID && !recording.current) {
        // neue Version still einspielen – App endet, beim nächsten Öffnen läuft die neue
        void installReady().catch(() => {});
      }
      updateWatch();
    });
    return () => {
      sub.remove();
      setDeliver(null);
      onDark(null);
    };
  }, [sendGeo, flush, updateWatch, checkAlive, inject, checkGps]);

  // Android, Tour läuft, App vorn: Ortung prüfen (falls das Modul fehlt) und ggf. neu anmelden
  useEffect(() => {
    if (!ANDROID) return;
    const t = setInterval(() => {
      if (!recording.current) return;
      checkGps();
      void reviveTour();
    }, 10_000);
    return () => clearInterval(t);
  }, [checkGps]);

  // App über einen Link geöffnet (Einladung): dorthin – beim Start als erste Seite, sonst in der laufenden WebView
  useEffect(() => {
    Linking.getInitialURL()
      .then((u) => setStart(target(u) ?? '/'))
      .catch(() => setStart('/'));
    const sub = Linking.addEventListener('url', ({ url }) => {
      const to = target(url);
      if (to) inject(`(window.__trekkingOpen && window.__trekkingOpen(${JSON.stringify(to)})) || location.assign(${JSON.stringify(to)})`);
    });
    return () => sub.remove();
  }, [inject]);

  const onNav = useCallback(
    async (m: NavMsg) => {
      setNav(m);
      // Android: während der Tour liegt TREKKING über dem Sperrbildschirm – Handy an = App bedienbar, ohne PIN (iPhone erlaubt das nicht)
      showWhenLocked(!!m.on);
      if (m.on && !recording.current) {
        recording.current = true;
        // Android 13+: ohne Erlaubnis keine Mitteilung der Aufzeichnung (Zeit, Strecke … – modules/live-note); Aufzeichnung läuft trotzdem
        if (ANDROID && Number(Platform.Version) >= 33) await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS').catch(() => undefined);
        background.current = await startTour().catch(() => false);
        gps.current = await gpsOn();
        if (ANDROID) watchGps(gpsChanged);
        if (!background.current)
          Alert.alert(
            isEn() ? 'Allow location' : 'Standort erlauben',
            isEn()
              ? ANDROID
                ? 'So TREKKING can record your tour: Permissions → Location → “Allow only while using the app”.'
                : 'So TREKKING can record your tour: Settings → TREKKING → Location → “While Using the App”.'
              : ANDROID
                ? 'Damit TREKKING deine Tour aufzeichnet: Berechtigungen → Standort → „Nur bei Nutzung der App zulassen“.'
                : 'Damit TREKKING deine Tour aufzeichnet: Einstellungen → TREKKING → Standort → „Beim Verwenden der App“.',
            [
              { text: isEn() ? 'Later' : 'Später', style: 'cancel' },
              { text: isEn() ? 'Settings' : 'Einstellungen', onPress: () => void Linking.openSettings() },
            ],
          );
      } else if (!m.on && recording.current) {
        recording.current = false;
        background.current = false;
        watchGps(null);
        await stopTour().catch(() => {});
      }
      updateWatch();
      // Seite: zeichnet die App bei gesperrtem Bildschirm auf? → „Akku sparen“ lässt den Bildschirm ausgehen (app/src/lib/pocket.ts)
      if (m.on) inject(`window.__trekkingBg && window.__trekkingBg(${background.current})`);
    },
    [updateWatch, inject, gpsChanged],
  );

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      let m: { type?: string; [k: string]: unknown };
      try {
        m = JSON.parse(e.nativeEvent.data);
      } catch {
        return;
      }
      switch (m.type) {
        case 'replayed':
          if (typeof m.upTo === 'number') ackBuffer(m.upTo);
          // inzwischen Neues gesammelt (live geht erst bei leerem Puffer) → gleich hinterher
          if (peekBuffer().length) flush();
          break;
        case 'pong':
          if (alive.current) clearTimeout(alive.current);
          alive.current = null;
          break;
        case 'boot':
          // Brücke frisch geladen = Seite lädt neu → bis „ready“ nichts schicken (Punkte sammeln)
          ready.current = false;
          break;
        case 'ready':
          ready.current = true;
          setCovered(false);
          acks.current = m.ack === true;
          if (lastLoc.current && Date.now() - lastLoc.current.timestamp < 60_000) sendGeo(lastLoc.current);
          flush();
          sendInsets();
          break;
        case 'geo':
          if (m.op === 'watch') {
            watchers.current = Number(m.n) || 0;
            updateWatch();
            if (watchers.current && lastLoc.current && Date.now() - lastLoc.current.timestamp < 60_000) sendGeo(lastLoc.current);
          } else if (m.op === 'once') {
            currentPosition()
              .then((l) => (l ? sendGeo(l) : denied()))
              // 3 = noch kein Fix (ohne Netz dauert der erste Minuten) → Seite sagt „Noch kein GPS-Signal“, 2 = Ortung aus,
              // 'Genauigkeit aus' = Android nur mit GPS (drinnen nie ein Fix) → Seite bietet den Systemdialog an (op 'accuracy')
              .catch((e) =>
                inject(
                  `window.__trekkingGeoError && window.__trekkingGeoError(${e?.message === 'off' ? "2, 'Ortung aus'" : e?.message === 'coarse' ? "3, 'Genauigkeit aus'" : "3, 'Noch kein GPS-Signal'"})`,
                ),
              );
          } else if (m.op === 'ensure') {
            // vor dem Aufzeichnen: erlaubt + Ortung an (Android: Systemdialog „Standort aktivieren“) → 'ok' | 'denied' | 'off'
            const id = Number(m.id) || 0;
            void ensureLocation()
              .catch(() => 'ok' as const)
              .then((r) => inject(`window.__trekkingEnsure && window.__trekkingEnsure(${id}, ${JSON.stringify(r)})`));
          } else if (m.op === 'accuracy') {
            void improveAccuracy().catch(() => {});
          }
          break;
        case 'nav':
          if (!m.on) (clearKm(), clearGroupLive(), clearWorkout());
          kmPaused(!!m.pausedAt);
          workoutPaused(!!m.pausedAt);
          void onNav(m as unknown as NavMsg);
          break;
        case 'km':
          setKm(m as unknown as KmMsg);
          break;
        case 'dark':
          setDark(m as unknown as DarkMsg);
          break;
        case 'guide':
          setGuide(m as unknown as GuideMsg);
          break;
        case 'workout':
          setWorkout(m as unknown as WorkoutMsg);
          break;
        case 'groupLive':
          setGroupLive(m);
          break;
        case 'say':
          if (typeof m.text === 'string') sayFromPage(m.text, typeof m.lang === 'string' ? m.lang : 'de-DE', typeof m.voice === 'string' ? m.voice : undefined, !!m.urgent);
          break;
        case 'hush':
          hush();
          break;
        case 'voices':
          void deviceVoices().then((l) => inject(`window.__trekkingVoices && window.__trekkingVoices(${JSON.stringify(l)})`));
          break;
        case 'savePhoto':
          if (typeof m.id === 'string' && typeof m.data === 'string') {
            const id = m.id;
            void savePhoto(id, m.data)
              .catch(() => false)
              .then((ok) => inject(`window.__trekkingPhotoSaved && window.__trekkingPhotoSaved(${JSON.stringify(id)}, ${ok})`));
          }
          break;
        case 'painted':
          // Startbild der Seite ist gezeichnet → das der App weg (gleiches Bild, kein Sprung)
          setCovered(false);
          break;
        case 'cover':
          saveCover(m);
          break;
        case 'look':
          if (typeof m.bg === 'string') saveBg(m.bg);
          break;
        case 'lang':
          if (setLang(m.lang)) planExpiryNotes();
          break;
        case 'expiryNotes':
          setExpiryNotes(m.on !== false);
          break;
        case 'icon':
          if (typeof m.name === 'string' || m.name === null) setAppIcon(m.name as string | null);
          break;
        case 'theme':
          setScheme(m.mode);
          break;
        case 'wake':
          // Bildschirm wach (Navigation) – die Android-WebView kennt navigator.wakeLock nicht
          if (m.on) void activateKeepAwakeAsync('page').catch(() => {});
          else void deactivateKeepAwake('page').catch(() => {});
          break;
        case 'file':
          if (typeof m.name === 'string' && typeof m.data === 'string')
            void shareFile(m.name, m.data).catch(() => Alert.alert(isEn() ? 'Sharing failed' : 'Teilen nicht möglich'));
          break;
        case 'share':
          void shareText(String(m.title ?? ''), String(m.text ?? ''), String(m.url ?? '')).catch(() => {});
          break;
        case 'selfUpdate':
          void updateNow(BUILD).then((ok) => {
            if (!ok) wantUpdate.current = true;
          });
          break;
        case 'bar':
          setBar(barFor(typeof m.color === 'string' ? m.color : null));
          break;
        case 'note':
          // neue Mitteilung (Nachricht, Einladung, Anfrage …) – die WebView kennt keine Notification
          void inboxNote(m);
          break;
        case 'badge':
          inboxBadge(m.n);
          break;
        case 'health':
          // Health Connect (Android): Rechte, Trainings, Schlaf/Ruhepuls/HRV – Antwort immer, auch bei Fehler (null)
          if (typeof m.id === 'string') {
            const id = m.id;
            void health(m)
              .catch(() => null)
              .then((r) => inject(`window.__trekkingHealth && window.__trekkingHealth(${JSON.stringify(id)}, ${JSON.stringify(r ?? null)})`));
          }
          break;
        case 'ble':
          // Bluetooth-Sensoren (Android): suchen, verbinden, Messwerte an die Seite
          void ble(m, inject).catch(() => undefined);
          break;
        case 'settings':
          // Einstellungen dieser App (Standort gesperrt → Berechtigungen), Seite bietet es nur an, wenn die App es kann
          void Linking.openSettings();
          break;
        case 'google':
          if (typeof m.url === 'string' && m.url.startsWith('https://accounts.google.com/'))
            void WebBrowser.openAuthSessionAsync(m.url, 'trekking://google').then((r) => {
              if (r.type !== 'success' || !r.url) return;
              const hash = r.url.slice(r.url.indexOf('#'));
              if (hash.startsWith('#')) inject(`location.replace('/profil/konto' + ${JSON.stringify(hash)})`);
            });
          break;
      }
    },
    [flush, updateWatch, sendGeo, denied, inject, onNav, sendInsets],
  );

  if (failed)
    return (
      <View style={[styles.fill, styles.center]}>
        <StatusBar style="light" />
        <Text style={styles.title}>Keine Verbindung</Text>
        <Text style={styles.text}>TREKKING braucht beim ersten Start Internet.</Text>
        <Pressable style={styles.button} onPress={() => setFailed(false)}>
          <Text style={styles.buttonText}>Nochmal</Text>
        </Pressable>
      </View>
    );

  if (start == null)
    return (
      <View style={[styles.fill, { backgroundColor: savedBg }]}>
        <Cover source={COVER} color={savedBg} />
      </View>
    );

  return (
    <KeyboardAvoidingView style={[styles.fill, { backgroundColor: savedBg }]} behavior={ANDROID ? 'height' : undefined} enabled={ANDROID}>
      <StatusBar style={bar} />
      <Web
        ref={web}
        source={{ uri: `${HOME}${start}` }}
        style={[styles.fill, { backgroundColor: savedBg }]}
        injectedJavaScriptBeforeContentLoaded={BRIDGE}
        injectedJavaScriptBeforeContentLoadedForMainFrameOnly
        onMessage={onMessage}
        onLoadStart={() => {
          // Android meldet auch jeden Seitenwechsel in der App (history.pushState, react-native-webview doUpdateVisitedHistory) als Laden →
          // dort verwarf die App danach jeden Standort (Nutzer 30.11.: „kein GPS“). Echtes Neuladen meldet die Brücke selbst ({type:'boot'}).
          if (!ANDROID) ready.current = false;
          // Seite lädt neu (z. B. automatisches Update beim Zurückholen) → kein Lebenszeichen mehr erwarten
          if (alive.current) clearTimeout(alive.current);
          alive.current = null;
        }}
        // iOS 26: Schleier unter der Statusleiste aus (Seite zeichnet bis an den Rand, Nutzer 30.11.)
        onLoadEnd={() => {
          hideEdgeEffects();
          // falls die Seite sich nicht meldet (ältere Fassung im Speicher)
          setTimeout(() => setCovered(false), 400);
          // Android: Einspritzen bei onPageStarted kann verloren gehen (Neuladen nach beendetem Web-Prozess) → hier nochmal; die Brücke
          // legt sich nur einmal an bzw. trägt bei der Ersatz-Brücke der Seite (index.html) die Angaben dieser App nach
          if (ANDROID) web.current?.injectJavaScript(BRIDGE);
        }}
        onError={() => setFailed(true)}
        // System hat den Web-Prozess beendet (iOS im Hintergrund bei Speichermangel, Android-Renderer weg) → sonst bleibt nur die
        // Hintergrundfarbe stehen, bis man die App ganz schließt (Nutzer 26.11.: „Startbildschirm sehr lange blau“)
        onContentProcessDidTerminate={reload}
        onRenderProcessGone={reload}
        limitsNavigationsToAppBoundDomains
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        bounces={false}
        allowsInlineMediaPlayback
        mediaCapturePermissionGrantType="grant"
        allowsLinkPreview={false}
        allowsBackForwardNavigationGestures={false}
        sharedCookiesEnabled
        applicationNameForUserAgent={ANDROID ? 'TREKKING-Android/1' : 'TREKKING-iOS/1'}
        // Alle Adressen in den eigenen Handler: die Standard-Liste (nur http/https) prüft andere Schemata per canOpenURL – das ist ohne
        // LSApplicationQueriesSchemes bzw. <queries> immer false, sidestore:// und mailto: taten dann nichts (Nutzer 25.11.).
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={(r: ShouldStartLoadRequest) => {
          // Mail/Telefon/SideStore … an das System geben (alles außer Web-Adressen)
          if (!/^(https?|about|blob|data|file):/.test(r.url)) {
            void Linking.openURL(r.url);
            return false;
          }
          // Fremde Seiten (Quellen, Lawinendienste …) im Browser öffnen, die App bleibt auf TREKKING
          if (r.isTopFrame && /^https?:/.test(r.url) && !inApp(r.url)) {
            void Linking.openURL(r.url);
            return false;
          }
          return true;
        }}
        onOpenWindow={(e: WebViewOpenWindowEvent) => {
          // nur Web, Mail, Telefon und das eigene Update über SideStore – keine App-Links (trekking://, intent:) aus Seiteninhalten
          const u = e.nativeEvent.targetUrl;
          if (/^(https?|mailto|tel):/i.test(u) || /^sidestore:\/\/install\?url=https%3A%2F%2F(app\.my-trekking\.de|trek-king\.pages\.dev)%2Fapp%2FTREKKING\.ipa/.test(u)) void Linking.openURL(u);
        }}
        onNavigationStateChange={(st: { canGoBack: boolean }) => {
          canBack.current = st.canGoBack;
        }}
        // Android
        geolocationEnabled={false}
        allowFileAccess
        mediaPlaybackRequiresUserAction={false}
        overScrollMode="never"
        textZoom={100}
        androidLayerType="hardware"
        thirdPartyCookiesEnabled
      />
      {covered && <Cover source={COVER} color={savedBg} />}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: TEAL },
  center: { alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  title: { color: '#fff', fontSize: 22, fontWeight: '700' },
  text: { color: '#fff', fontSize: 16, textAlign: 'center' },
  button: { marginTop: 12, backgroundColor: '#fff', borderRadius: 28, paddingHorizontal: 32, paddingVertical: 14 },
  buttonText: { color: TEAL, fontSize: 17, fontWeight: '700' },
});
