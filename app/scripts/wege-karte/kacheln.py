# Aus den Kacheln eines Felds nur die behalten, die ganz darin liegen: kacheln.py <roh.pmtiles> <ausgabe.pmtiles> <stand JJJJ-MM-TT> <feld x-y>     (pip install pmtiles)
# Jede Kachel steht so in genau einer Datei. Mit --verzeichnis <ordner> <stand> <feld>…: wege.json schreiben, das die App als Erstes liest.
import json, os, sys
from pmtiles.reader import MmapSource, Reader, all_tiles
from pmtiles.tile import Compression, zxy_to_tileid
from pmtiles.writer import Writer

FELD, Z = 6, 10   # Raster der Dateien, kleinster Zoom der Kacheln


def schneiden(roh, ziel, stand, feld):
    fx, fy = map(int, feld.split('-'))
    with open(roh, 'rb') as f, open(ziel, 'wb') as out:
        quelle = MmapSource(f)
        kopf, w, n = Reader(quelle).header(), Writer(out), 0
        for (z, x, y), daten in all_tiles(quelle):
            if (x >> (z - FELD), y >> (z - FELD)) == (fx, fy):
                w.write_tile(zxy_to_tileid(z, x, y), daten)
                n += 1
        kopf['tile_compression'] = Compression.GZIP
        w.finalize(kopf, {'name': 'TREKKING Wege', 'attribution': '© OpenStreetMap contributors', 'stand': stand, 'vector_layers': [{'id': 'wege', 'fields': {'k': 'String', 'b': 'Number', 'g': 'Number', 's': 'Number'}}]})
    print(f'{feld}: {n} Kacheln, {os.path.getsize(ziel) / 1e6:.0f} MB')


def verzeichnis(ordner, stand, felder):
    """{stand, teile: [{datei, voll}]}; voll = ganz enthaltene Kacheln bei Zoom 10, je Zeile [von, bis]"""
    k, teile = 1 << (Z - FELD), []
    for feld in felder:
        x, y = map(int, feld.split('-'))
        teile.append({'datei': f'{stand}/{feld}.pmtiles', 'voll': {str(r): [x * k, x * k + k - 1] for r in range(y * k, y * k + k)}})
    json.dump({'stand': stand, 'teile': teile}, open(f'{ordner}/wege.json', 'w'), separators=(',', ':'))


if __name__ == '__main__':
    verzeichnis(sys.argv[2], sys.argv[3], sys.argv[4:]) if sys.argv[1] == '--verzeichnis' else schneiden(*sys.argv[1:])
