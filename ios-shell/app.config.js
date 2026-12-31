// Schalter für native Teile, die in einem Bau (noch) nicht mitkommen – app.json bleibt die Grundlage (Build-Nummern liest auch der Workflow dort).
// Health Connect (modules/health-connect, plugins/withHealthConnect): Nutzer 18.12. – Umzug-Bau (versionCode 20) OHNE, Health Connect kommt als
// eigener Bau, frühestens 26 (Chat „Zusammenspiel App und Uhr“; Berater 22.12.: Bau 21 / IPA 25 = nur Ansagen „Einheit + Strecke“, Bau 22 / IPA 26 = Runden und Acht, Bau 23 / IPA 27 = gesperrt wie offen, Bau 24 / IPA 28 = Warnung vor Dunkelheit, Varianten und Coach gesperrt, Bau 25 / IPA 29 = gesperrt dieselben Ansagen wie offen, beide Schalter bleiben aus). Zum Einschalten: HEALTH_CONNECT = true UND in package.json „expo.autolinking.exclude“ leeren.
// Aus: Modul nicht gelinkt → requireOptionalNativeModule liefert null → Brücke meldet health: false → die Seite blendet den Abschnitt aus.
// Bluetooth-Sensoren (modules/ble-sensors, 19.12.): ebenfalls frühestens ab Bau 26 – „ble-sensors“ aus „expo.autolinking.exclude“ nehmen und versionCode erhöhen.
// Kein Plugin nötig (Rechte stehen im Manifest des Moduls); aus = Brücke meldet ble: false, Seite zeigt den alten Hinweis.
const HEALTH_CONNECT = false;

module.exports = ({ config }) => {
  if (HEALTH_CONNECT) return config;
  return {
    ...config,
    plugins: (config.plugins ?? []).filter((p) => (Array.isArray(p) ? p[0] : p) !== './plugins/withHealthConnect'),
    android: { ...config.android, permissions: (config.android?.permissions ?? []).filter((x) => !x.startsWith('android.permission.health.')) },
  };
};
