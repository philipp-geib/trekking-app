#!/usr/bin/env bash
# Eigene Wege-Karte: Forstwege, Pfade, Rad-, Reit-, Gehwege (Ortsstraßen nur bis 11) ab Zoom 10. Lädt nichts hoch.
# Aufruf: bau.sh <ausgabe-ordner> [feld…]     ohne Felder: gebiet.txt. Ergebnis: wege.json + <stand>/<feld>.pmtiles
# Die Wege Europas holt holen.sh (36 GB Durchlauf) nach <ausgabe-ordner>/../europa.osm.pbf, falls noch nicht da (oder EUROPA=<datei>).
# Braucht osmium-tool (apt), tippecanoe, pmtiles, osmium (pip). Ab 14 zeichnet die Grundkarte selbst → Kacheln nur bis 13.
# Jedes Feld bekommt alle Wege, die es berühren, in voller Länge und mit etwas Rand; behalten werden nur seine eigenen Kacheln → an den Grenzen keine Lücke, nichts doppelt.
set -euo pipefail
hier=$(cd "$(dirname "$0")" && pwd); mkdir -p "$1"; aus=$(cd "$1" && pwd); shift
felder=("$@"); [ $# -gt 0 ] || read -ra felder <<< "$(grep -v '^#' "$hier/gebiet.txt" | tr '\n' ' ')"
europa=${EUROPA:-$aus/../europa.osm.pbf}
uhr() { echo "$(date +%T) $*"; }
[ -s "$europa" ] || "$hier/holen.sh" "$europa"
stand=$(cat "$europa.stand")
tmp=$(mktemp -d "${TMPDIR:-/tmp}/wege.XXXX"); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$aus/$stand"
echo '{"linear_tags":true,"area_tags":false,"include_tags":["highway","tracktype","surface","sac_scale","footway","bicycle","tunnel"]}' > "$tmp/export.json"
feld() {
  local f=$1 rand
  uhr "$f"
  mkdir "$tmp/$f"
  # Feld in Grad, dazu etwas Rand
  rand=$(python3 -I -c 'import math, sys
x, y = map(int, sys.argv[1].split("-"))
lat = lambda y: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 64))))
print(x * 5.625 - 180.02, lat(y + 1) - .02, x * 5.625 - 174.355, lat(y) + .02, sep=",")' "$f")
  # jedes Feld einzeln: alle auf einmal sprengen 16 GB Arbeitsspeicher
  osmium extract --no-progress -s complete_ways -b "$rand" "$europa" -o "$tmp/$f.osm.pbf"
  # in vier Strängen: das Umrechnen der Zeilen ist sonst der langsamste Schritt
  osmium export --no-progress "$tmp/$f.osm.pbf" -c "$tmp/export.json" -f geojsonseq -x print_record_separator=false --geometry-types=linestring -o - \
    | "$teiler" -n r/4 --filter "python3 -I '$hier/attr-weit.py' > \$FILE" - "$tmp/$f/w."
  rm "$tmp/$f.osm.pbf"
  tippecanoe -q -P -f -o "$tmp/$f/roh.pmtiles" -l wege -Z10 -z13 --no-feature-limit --no-tile-size-limit --coalesce --reorder --simplification=4 --no-simplification-of-shared-nodes -t "$tmp/$f" "$tmp/$f"/w.*
  python3 -I "$hier/kacheln.py" "$tmp/$f/roh.pmtiles" "$aus/$stand/$f.pmtiles" "$stand" "$f"
  rm -r "${tmp:?}/$f"
}
# neuere Ubuntu liefern ein anderes `split`, das nicht alles kann; das gewohnte heißt dort gnusplit
teiler=$(command -v gnusplit || command -v split)
export -f feld uhr; export hier aus stand tmp europa teiler
# zwei Felder gleichzeitig; scheitert eins, gibt es kein Verzeichnis
printf '%s\n' "${felder[@]}" | xargs -P 2 -I{} bash -euo pipefail -c 'feld {}'
python3 -I "$hier/kacheln.py" --verzeichnis "$aus" "$stand" "${felder[@]}"
uhr "fertig: $(du -sh "$aus/$stand" | cut -f1)"
