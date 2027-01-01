# Große Datei der Reihe nach auf die Standardausgabe, ohne sie zu speichern: strom.py <adresse>
# Vier Stücke gleichzeitig, jedes mit eigenen Versuchen. Wechselt die Datei mittendrin (neuer Stand), bricht es ab statt zu mischen.
import sys, time, urllib.request
from collections import deque
from concurrent.futures import ThreadPoolExecutor

STUECK, GLEICHZEITIG = 64 << 20, 4
url = sys.argv[1]
kopf = urllib.request.urlopen(urllib.request.Request(url, method='HEAD'), timeout=60).headers
groesse, marke = int(kopf['content-length']), kopf['etag'] or kopf['last-modified']


def hole(a):
    e = min(a + STUECK, groesse) - 1
    for versuch in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'Range': f'bytes={a}-{e}'}), timeout=60) as r:
                if (r.headers['etag'] or r.headers['last-modified']) != marke:
                    raise SystemExit('Datei wurde unterwegs erneuert, bitte neu starten')
                d = r.read()
            if r.status == 206 and len(d) == e - a + 1:
                return d
        except OSError as x:
            print(f'Stück {a >> 20} MB: {x}', file=sys.stderr)
        time.sleep(2 ** versuch)
    raise SystemExit('Laden gescheitert')


print(marke, groesse, file=sys.stderr)
with ThreadPoolExecutor(GLEICHZEITIG) as pool:
    offen, a = deque(), 0
    while a < groesse or offen:
        while a < groesse and len(offen) < GLEICHZEITIG + 1:
            offen.append(pool.submit(hole, a))
            a += STUECK
        sys.stdout.buffer.write(offen.popleft().result())
