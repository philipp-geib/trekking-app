// iPhone: eigene Ansicht der Live-Aktivität (wie Komoot: Sportart, laufende Zeit groß, Strecke · Aufstieg · Abstieg; mit Tour Abbiegehinweis).
// expo-live-activity kopiert seine Swift-Dateien nach ios/LiveActivity/ – hier danach (finalized = zuletzt) durch die eigenen aus
// ios-shell/live-activity/ ersetzt. Gleiche Dateinamen → im Xcode-Projekt schon eingetragen. Daten kommen als JSON im Untertitel (src/activity.ts).
const fs = require('fs');
const path = require('path');
const { withFinalizedMod } = require('expo/config-plugins');

module.exports = function withLiveActivityView(config) {
  return withFinalizedMod(config, [
    'ios',
    (c) => {
      const src = path.join(c.modRequest.projectRoot, 'live-activity');
      const dst = path.join(c.modRequest.platformProjectRoot, 'LiveActivity');
      if (!fs.existsSync(dst)) throw new Error('withLiveActivityView: ios/LiveActivity fehlt (expo-live-activity vor diesem Plugin eintragen)');
      for (const f of fs.readdirSync(src).filter((n) => n.endsWith('.swift'))) {
        if (!fs.existsSync(path.join(dst, f))) throw new Error(`withLiveActivityView: ${f} gibt es in expo-live-activity nicht mehr`);
        fs.copyFileSync(path.join(src, f), path.join(dst, f));
      }
      return c;
    },
  ]);
};
