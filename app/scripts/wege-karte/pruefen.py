# Vor dem Hochladen: pruefen.py <ausgabe-ordner> [adresse der bisherigen wege.json]     (pip install pmtiles)
# Bricht ab, wenn eine Datei fehlt oder zu groß ist, bekannte Orte leer sind oder ein Feld deutlich kleiner ist als beim letzten Mal.
import json, os, sys, urllib.error, urllib.request
from urllib.parse import urljoin
from pmtiles.reader import MmapSource, Reader

def hole(url, art='GET'):
    # mit eigenem Namen: die Kennung von Python weist Cloudflare mit 403 ab
    return urllib.request.urlopen(urllib.request.Request(url, method=art, headers={'User-Agent': 'karten-pruefung/1.0'}), timeout=60)


ordner, alt = sys.argv[1], (sys.argv[2:] or [None])[0]
# Kacheln bei Zoom 10 mit sicher vielen Wegen
ORTE = {'Garmisch': (543, 358), 'Rhön': (540, 345), 'Hamburg': (540, 331), 'Wien': (558, 355), 'Zermatt': (533, 364), 'Chamonix': (531, 364), 'Dolomiten': (545, 362), 'Bled': (552, 362)}
teile = json.load(open(f'{ordner}/wege.json'))['teile']
fehler = []
for t in teile:
    g = os.path.getsize(f"{ordner}/{t['datei']}")
    if g > 512e6:
        fehler.append(f"{t['datei']} ist mit {g / 1e6:.0f} MB zu groß (Grenze 512 MB)")
for ort, (x, y) in ORTE.items():
    t = next((t for t in teile if (r := t['voll'].get(str(y))) and r[0] <= x <= r[1]), None)
    if not t:
        continue
    with open(f"{ordner}/{t['datei']}", 'rb') as f:
        if len(Reader(MmapSource(f)).get(10, x, y) or b'') < 10_000:
            fehler.append(f'{ort}: kaum Wege')
if alt:
    try:
        bisher = json.load(hole(alt))['teile']
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
        bisher = []   # erster Lauf
    neu = {t['datei'].split('/')[-1]: t['datei'] for t in teile}
    for t in bisher:
        name = t['datei'].split('/')[-1]
        vorher = int(hole(urljoin(alt, t['datei']), 'HEAD').headers['content-length'])
        if name not in neu:
            fehler.append(f'{name} fehlt, war bisher da')
        elif os.path.getsize(f'{ordner}/{neu[name]}') < 0.8 * vorher:
            fehler.append(f'{name} ist mehr als 20 % kleiner als bisher')
print('\n'.join(fehler) or f'{len(teile)} Dateien in Ordnung')
sys.exit(1 if fehler else 0)
