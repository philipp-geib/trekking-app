# Android-Mitteilung (modules/live-note): Figur bzw. Pfeil der Live-Aktivität als weiße Bilder (transparent) – die Kachel in der
# gewählten App-Farbe legt das Modul zur Laufzeit darunter. Quelle assets/liveActivity (live-figures.mjs, live-icons.py).
# Aufruf: python3 scripts/note-icons.py
import os, shutil
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'assets', 'liveActivity')
OUT = os.path.join(HERE, '..', 'modules', 'live-note', 'android', 'src', 'main', 'res', 'drawable-nodpi')
shutil.rmtree(OUT, ignore_errors=True)
os.makedirs(OUT)
n = 0
for f in sorted(os.listdir(SRC)):
    if not f.endswith('.png') or f == 'rec.png' or f.startswith('ico-'):
        continue
    fig = f.startswith('fig-')
    name = ('fig_' if fig else 'arr_') + f[4 if fig else 0:-4].replace('-', '_') + '.png'
    shutil.copyfile(os.path.join(SRC, f), os.path.join(OUT, name))
    n += 1
print(n, 'Bilder →', os.path.relpath(OUT))
