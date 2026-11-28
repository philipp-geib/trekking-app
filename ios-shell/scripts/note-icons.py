# Android-Mitteilung (modules/live-note): Figur bzw. Pfeil der Live-Aktivität auf Teal-Kachel – weiß allein wäre auf heller Mitteilung unsichtbar.
# Quelle assets/liveActivity (live-figures.mjs, live-icons.py). Aufruf: python3 scripts/note-icons.py
import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'assets', 'liveActivity')
OUT = os.path.join(HERE, '..', 'modules', 'live-note', 'android', 'src', 'main', 'res', 'drawable-nodpi')
S, R, K = 192, 44, 4
TEAL = (0x43, 0x84, 0x82, 255)

def tile():
    big = Image.new('L', (S * K, S * K), 0)
    ImageDraw.Draw(big).rounded_rectangle([0, 0, S * K - 1, S * K - 1], R * K, fill=255)
    t = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    t.paste(Image.new('RGBA', (S, S), TEAL), (0, 0), big.resize((S, S), Image.LANCZOS))
    return t

base = tile()
os.makedirs(OUT, exist_ok=True)
n = 0
for f in sorted(os.listdir(SRC)):
    if not f.endswith('.png') or f == 'rec.png':
        continue
    im = Image.open(os.path.join(SRC, f)).convert('RGBA')
    fig = f.startswith('fig-')
    box = 172 if fig else 112  # Figur fast randvoll (Szene), Pfeil mit Luft
    sc = box / max(im.size)
    im = im.resize((round(im.width * sc), round(im.height * sc)), Image.LANCZOS)
    t = base.copy()
    t.alpha_composite(im, ((S - im.width) // 2, (S - im.height) // 2 + (6 if fig else 0)))
    # Ecken der Szene an der Kachel abschneiden
    mask = base.split()[3]
    t.putalpha(Image.composite(t.split()[3], Image.new('L', (S, S), 0), mask))
    name = ('fig_' if fig else 'arr_') + f[4 if fig else 0:-4].replace('-', '_') + '.png'
    t.quantize(colors=32, method=Image.Quantize.FASTOCTREE).save(os.path.join(OUT, name), optimize=True)
    n += 1
print(n, 'Bilder →', os.path.relpath(OUT))
