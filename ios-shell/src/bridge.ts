// Wird vor dem Laden jeder Seite in die WebView gespritzt: kennzeichnet die App (window.TREKKING_SHELL) und ersetzt
// navigator.geolocation durch den Standort der App (kein Website-Standort-Dialog, Aufzeichnung bei gesperrtem Bildschirm).
// App → Seite: window.__trekkingGeo(pos), window.__trekkingGeoError(code, text). Seite → App: postMessage {type:'geo', …}.
// workout: App sagt die Schritte einer geführten Einheit bei gesperrtem Bildschirm an ({type:'workout'}, src/workout.ts).
// speech: Seite spricht über die App ({type:'say'|'hush'|'voices'}, Antwort window.__trekkingVoices(list)).
// renew: iPhone-App erinnert vor dem Ablauf (SideStore) – Seite zeigt dafür einen Schalter, meldet {type:'expiryNotes', on}.
// build: Build-Nummer der App (Android versionCode / iOS buildNumber) → Update-Hinweis der Seite (lib/appUpdate).
// wake/files/share/theme (version 4): Bildschirm wach, Datei bzw. Link teilen, Hell/Dunkel der App = Einstellung der Seite.
// mic: WebView darf aufs Mikrofon (Spracheingabe im KI-Chat, ab buildNumber 4).
// accuracy: Android-App zeigt auf {type:'geo', op:'accuracy'} den Systemdialog „Standortgenauigkeit“ (drinnen sonst kein Fix).
// ensure (version 5): {type:'geo', op:'ensure', id} → window.__trekkingEnsure(id, 'ok'|'denied'|'off') – vor dem Aufzeichnen; Android schaltet die Ortung per Systemdialog ein.
// selfUpdate: Android-App spielt neue Versionen selbst ein ({type:'selfUpdate'} = jetzt, mit einmaliger Freigabe).
// groupLive: App schickt die Position der Gruppentour bei gesperrtem Bildschirm selbst ({type:'groupLive', url, anon, key, group}, src/groupLive.ts).
// baro (buildNumber 14 / versionCode 12): Standorte einer Tour tragen coords.pressure (hPa, src/baro.ts) → Höhenmeter wie Strava.
// inbox (version 6, versionCode 15 / buildNumber 18): {type:'note', id, title, body, url} = Mitteilung, {type:'badge', n} = Zahl am App-Symbol (modules/inbox-note).
// dark (Bau 28/24): {type:'dark'} = Warnung vor Dunkelheit gesperrt weiterrechnen (src/dark.ts) → window.__trekkingDark(id, run); __trekkingOpen(to) = Mitteilung ohne Neuladen öffnen.
// guide (Bau 29/25): {type:'guide'} = Abfahrten, Abzweigung oder Kurve, anderer Weg, Rückweg (src/same.ts) → window.__trekkingSaid(trip, said, first) beim Entsperren.
// along (Bau 27/23): Hülle übernimmt die Stelle der Seite auf der Tour (nav `route.along`, km `along`; src/guide.ts).
// cover (Bau 27/23): {type:'cover', key, night, data} = Startbild fürs nächste Öffnen, {type:'painted'} = Startbild der Seite steht (src/cover.tsx).
// insets: Ränder in CSS-Pixeln (Android zeichnet randlos, die WebView meldet sie aber nicht über env(safe-area-inset-*)).
// ble (versionCode 21, nur Android): {type:'ble', op, …} → window.__trekkingBle({ev, …}) – Wattmesser/Pulsgurt/Uhr (src/ble.ts); Standorte tragen coords.hr / coords.pw.
// health (versionCode 20, nur Android): {type:'health', op, id, …} → window.__trekkingHealth(id, Ergebnis) – Health Connect lesen (src/health.ts).
// settings (versionCode 13 / buildNumber 17): {type:'settings'} öffnet die Einstellungen der App (Standort gesperrt → ein Tipp statt Wegbeschreibung).
// Android spritzt dies erst bei onPageStarted ein (evaluateJavascript) – nach einem Neuladen zu spät oder gar nicht (Nutzer 13.12.: Seite hielt sich
// für Chrome, Aufzeichnung brach ab). Deshalb legt app/public/index.html dieselbe Brücke selbst an, wenn sie fehlt (rescue: true); Änderungen am
// Standort-Teil hier auch dort nachziehen (app/src/lib/__tests__/shellRescue.test.ts vergleicht beide).
export const bridge = (platform: string, insets: { top: number; bottom: number }, build = 0, selfUpdate = false, health = false, ble = false) => `(function () {
  var info = { version: 6, inbox: true, settings: true, baro: true, ensure: true, groupLive: true, speech: true, workout: true, sessionGuide: true, along: true, ways: true, dark: true, guide: true, cover: true, photos: true, wake: true, files: true, share: true, theme: true, selfUpdate: ${selfUpdate}, health: ${health}, ble: ${ble}, accuracy: ${platform === 'android'}, icons: ${platform === 'ios'}, renew: ${platform === 'ios'}, mic: ${platform === 'ios'}, build: ${build}, platform: ${JSON.stringify(platform)}, insets: ${JSON.stringify(insets)} };
  if (window.TREKKING_SHELL) {
    // Seite hat die Brücke schon selbst angelegt (app/public/index.html) → nur die Angaben dieser App nachtragen
    if (window.TREKKING_SHELL.rescue) { for (var k in info) window.TREKKING_SHELL[k] = info[k]; try { localStorage.setItem('trekking:shell', JSON.stringify(info)); } catch (e) {} }
    return;
  }
  window.TREKKING_SHELL = info;
  var send = function (m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); };
  try { send({ type: 'boot' }); } catch (e) {}
  var watchers = {}, next = 1, pending = [], last = null;
  var count = function () { return Object.keys(watchers).length; };
  var geo = {
    getCurrentPosition: function (ok, fail, opt) {
      var age = (opt && opt.maximumAge) || 0;
      if (last && Date.now() - last.timestamp <= Math.max(age, 5000)) { setTimeout(function () { ok(last); }, 0); return; }
      pending.push({ ok: ok, fail: fail });
      send({ type: 'geo', op: 'once' });
    },
    watchPosition: function (ok, fail) {
      var id = next++;
      watchers[id] = { ok: ok, fail: fail };
      send({ type: 'geo', op: 'watch', n: count() });
      if (last) setTimeout(function () { if (watchers[id]) ok(last); }, 0);
      return id;
    },
    clearWatch: function (id) {
      if (!watchers[id]) return;
      delete watchers[id];
      send({ type: 'geo', op: 'watch', n: count() });
    }
  };
  try { Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true }); } catch (e) {}
  window.__trekkingGeo = function (p) {
    last = p;
    pending.splice(0).forEach(function (x) { try { x.ok(p); } catch (e) {} });
    Object.keys(watchers).forEach(function (k) { try { watchers[k].ok(p); } catch (e) {} });
  };
  window.__trekkingGeoError = function (code, text) {
    var e = { code: code, message: text, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 };
    pending.splice(0).forEach(function (x) { if (x.fail) x.fail(e); });
    Object.keys(watchers).forEach(function (k) { if (watchers[k].fail) watchers[k].fail(e); });
  };
})();
true;`;
