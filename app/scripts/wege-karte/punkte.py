# Zweiter Durchlauf von holen.sh: aus der großen Datei (Standardeingabe) nur die Punkte, die die Wege brauchen.
# Aufruf: punkte.py <wege.osm.pbf> <ausgabe.osm.pbf>     (pip install osmium)
import sys
import osmium

wege, aus = sys.argv[1:]
gebraucht = osmium.IdTracker()
# nur die Nummern der Wege in Python, ihre Punkte sucht osmium selbst (achtmal schneller)
for w in osmium.FileProcessor(wege, osmium.osm.WAY):
    gebraucht.add_way(w.id)
gebraucht.complete_backward_references(wege)
with osmium.SimpleWriter(aus) as ziel:
    osmium.apply(osmium.io.Reader(osmium.io.File('-', 'pbf'), osmium.osm.NODE), gebraucht.id_filter(), ziel)
    osmium.apply(osmium.io.Reader(wege), ziel)
