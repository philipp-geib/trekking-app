#!/usr/bin/env bash
# Spiegelt die Hülle ins öffentliche Repo philipp-geib/trekking-app (dort laufen die Mac-Builds kostenlos).
# Ohne Android-Schlüssel (der liegt dort nur als Secret ANDROID_KEYSTORE + ANDROID_KEYSTORE_PASSWORD). Aufruf: bash ios-shell/scripts/sync-public.sh <Klon von trekking-app>
set -euo pipefail
DST="${1:?Ziel-Ordner (Klon von trekking-app)}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
find "$DST" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
git ls-files ios-shell | grep -v -e '^ios-shell/android-signing/' -e '^ios-shell/public/' | while read -r f; do
  mkdir -p "$DST/$(dirname "$f")" && cp "$f" "$DST/$f"
done
mkdir -p "$DST/app/src/lib" "$DST/.github/workflows"
# reine Rechenmodule, die die Hülle direkt einbindet (Abhängigkeiten mitnehmen!)
cp app/src/lib/{geo,turns,kmVoice,moving,spoken,trackFilter,sport,hiking,sportPose,arriveGate,lapRules,lapGoal,sensorParse,sessionCoachRules,fuelRules,navigation,arTrack,arTurnRules,arrival,baroClimb,liveEle,moveWait,rejoin,turnBack,wayRide,darkWarn,descentRules,leaveBlind,wrongWay}.ts "$DST/app/src/lib/"
cp ios-shell/public/README.md "$DST/README.md"
cp ios-shell/public/workflows/ipa.yml "$DST/.github/workflows/ipa.yml"
cp ios-shell/public/workflows/apk.yml "$DST/.github/workflows/apk.yml"
# Knotenpunkte sammeln (läuft dort kostenlos, Secret SUPABASE_SERVICE_KEY): Skript + seine zwei Rechenmodule
mkdir -p "$DST/app/scripts/knoten"
cp app/scripts/knoten/{sammeln,osm,merge}.mjs "$DST/app/scripts/knoten/"
cp app/src/lib/{bikeQueries,bikeRoutes,loipenVorrat}.ts "$DST/app/src/lib/"
cp ios-shell/public/workflows/knoten.yml "$DST/.github/workflows/knoten.yml"
# Vorrat aus OSM-Länderdateien (Geofabrik + osmium, ohne Overpass)
cp ios-shell/public/workflows/vorrat-osm.yml "$DST/.github/workflows/vorrat-osm.yml"
printf 'node_modules/\n.expo/\n/ios-shell/ios/\n/ios-shell/android/\n*.ipa\n*.apk\n' > "$DST/.gitignore"
echo "Gespiegelt: $(git rev-parse --short HEAD)"
