// Android: Health Connect (modules/health-connect). Ohne diese Einträge zeigt das System den Rechte-Dialog nicht:
// – MainActivity nimmt „Warum braucht die App das?“ an (ACTION_SHOW_PERMISSIONS_RATIONALE, Android ≤ 13),
// – ab Android 14 dasselbe über einen Alias mit VIEW_PERMISSION_USAGE / HEALTH_PERMISSIONS,
// – Health Connect verlangt Android 8; die App läuft ab 7 → overrideLibrary (das Modul prüft die Version selbst).
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

const RATIONALE = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
const ALIAS = 'ViewPermissionUsageActivity';

module.exports = function withHealthConnect(config) {
  return withAndroidManifest(config, (c) => {
    const manifest = c.modResults.manifest;
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const sdk = (manifest['uses-sdk'] ??= [{ $: {} }]);
    sdk[0].$ = { ...sdk[0].$, 'tools:overrideLibrary': 'androidx.health.connect.client' };

    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    const filters = (main['intent-filter'] ??= []);
    if (!filters.some((f) => f.action?.some((a) => a.$['android:name'] === RATIONALE)))
      filters.push({ action: [{ $: { 'android:name': RATIONALE } }] });

    const aliases = (app['activity-alias'] ??= []);
    if (!aliases.some((a) => a.$['android:name'] === ALIAS))
      aliases.push({
        $: {
          'android:name': ALIAS,
          'android:exported': 'true',
          'android:targetActivity': '.MainActivity',
          'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }],
            category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
          },
        ],
      });
    return c;
  });
};
