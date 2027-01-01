# geojsonseq (osmium export) -> kleine Eigenschaften für die Kartendatei. Ohne Netz, liest stdin, schreibt stdout.
# k: track | path | cycleway | bridleway | footway | street · b = 1 befestigt (wie die Grundkarte: `surface`) · g = Güte 1–5 (nur track) · s = SAC 1–6 (nur path)
import sys, json

# dieselbe Liste wie die Kacheln der Grundkarte (OpenMapTiles `surface=paved`): beim Übergang zu ihr (Zoom 14) ändert sich kein Weg
BEFESTIGT = {'paved', 'asphalt', 'cobblestone', 'concrete', 'concrete:lanes', 'concrete:plates', 'metal', 'paving_stones', 'sett', 'unhewn_cobblestone', 'wood'}
# Fußweg auf Naturboden = Wanderweg (viele Wege im Wald heißen in OSM `footway`) → früh zeigen; befestigt oder ohne Angabe = Gehweg im Ort
NATUR = {'unpaved', 'compacted', 'dirt', 'earth', 'fine_gravel', 'grass', 'gravel', 'ground', 'mud', 'pebblestone', 'rock', 'sand', 'woodchips', 'stepping_stones', 'snow', 'ice'}
SAC = ['hiking', 'mountain_hiking', 'demanding_mountain_hiking', 'alpine_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking']
STRASSE = {'residential', 'unclassified', 'living_street', 'road'}


def feature(f):
    p = f['properties']
    h = p.get('highway')
    if f['geometry']['type'] != 'LineString' or p.get('tunnel', 'no') not in ('no', 'culvert'):
        return None
    s = p.get('surface')
    if h in STRASSE:
        # Ortsstraßen zeigt die Grundkarte ab 12 selbst
        return {'type': 'Feature', 'tippecanoe': {'maxzoom': 11}, 'properties': {'k': 'street'}, 'geometry': f['geometry']}
    q, t = {'k': h}, {}
    if s in BEFESTIGT:
        q['b'] = 1
    if h == 'track':
        g = p.get('tracktype', '')
        if g[:5] == 'grade' and g[5:] in ('1', '2', '3', '4', '5'):
            q['g'] = int(g[5])
    elif h in ('footway', 'pedestrian'):
        if p.get('bicycle') == 'designated':
            q['k'] = 'cycleway'
        elif h == 'footway' and (s in NATUR or p.get('sac_scale') in SAC):
            q['k'] = 'path'
        elif p.get('footway') in ('sidewalk', 'crossing', 'traffic_island', 'access_aisle'):
            return None
        else:
            q = {'k': 'footway'}
            t = {'minzoom': 13}
    elif h == 'path' and p.get('bicycle') == 'designated':
        q['k'] = 'cycleway'
    if q['k'] == 'path' and p.get('sac_scale') in SAC:
        q['s'] = SAC.index(p['sac_scale']) + 1
    if q['k'] in ('cycleway', 'path', 'bridleway'):
        q.pop('b', None)
    return {'type': 'Feature', **({'tippecanoe': t} if t else {}), 'properties': q, 'geometry': f['geometry']}


if __name__ == '__main__':
    for line in sys.stdin:
        line = line.strip('\x1e\n ')
        if line:
            f = feature(json.loads(line))
            if f:
                print(json.dumps(f, separators=(',', ':')))
