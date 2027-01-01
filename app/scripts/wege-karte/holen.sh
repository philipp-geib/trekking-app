#!/usr/bin/env bash
# Alle Wege Europas aus der großen OSM-Datei (36 GB) ziehen, ohne sie zu speichern: holen.sh <ausgabe.osm.pbf> [adresse]
# Zweimal durchlaufen lassen: erst die Wege, dann nur die Punkte, die sie brauchen. Eine Quelle, ein Stand → keine Ländergrenzen, nichts doppelt.
# Spiegel von Geofabrik (GWDG Göttingen); Geofabrik selbst hat dieselbe Datei unter https://download.geofabrik.de/europe-latest.osm.pbf
# Braucht osmium-tool (apt) und osmium (pip).
set -euo pipefail
hier=$(cd "$(dirname "$0")" && pwd); aus=$1; rm -f "$aus"
url=${2:-https://ftp5.gwdg.de/pub/misc/openstreetmap/download.geofabrik.de/europe-latest.osm.pbf}
arten=track,path,cycleway,bridleway,footway,pedestrian,residential,unclassified,living_street,road
echo "$(date +%T) Wege"
python3 -I "$hier/strom.py" "$url" 2> "$aus.1" | osmium tags-filter --no-progress -R -F pbf - "w/highway=$arten" -o "$aus.wege.osm.pbf" --overwrite
# Stand der Daten, steht im Kopf der Datei
osmium fileinfo -g header.option.osmosis_replication_timestamp "$aus.wege.osm.pbf" | cut -c1-10 > "$aus.stand"
echo "$(date +%T) Punkte dazu"
python3 -I "$hier/strom.py" "$url" 2> "$aus.2" | python3 -I "$hier/punkte.py" "$aus.wege.osm.pbf" "$aus"
# beide Durchläufe müssen dieselbe Datei gesehen haben
[ "$(head -1 "$aus.1")" = "$(head -1 "$aus.2")" ] || { echo "Datei wurde zwischendurch erneuert, bitte neu starten" >&2; rm "$aus"; exit 1; }
rm "$aus.wege.osm.pbf" "$aus.1" "$aus.2"
echo "$(date +%T) fertig: $(du -h "$aus" | cut -f1)"
