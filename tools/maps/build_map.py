#!/usr/bin/env python3
"""
Turns real map data into a block world for the game (a developer tool: the game itself never
downloads anything; it only loads the generated js/maps/<id>.js).

Data:
  * OpenStreetMap (© OpenStreetMap contributors, ODbL): buildings with floor counts, streets,
    footpaths, parking, playgrounds, pitches, schools, shops, bus stops, trees.
  * SRTM 30 m elevation (NASA, public domain) via OpenTopoData.
Google / Yandex maps are NOT used: their terms forbid copying map data.

Usage:
  python3 tools/maps/build_map.py nornork            # convert the saved raw data
  python3 tools/maps/build_map.py nornork --download # fetch fresh raw data first (be gentle)
  python3 tools/maps/build_map.py nornork --preview out.png   # also draw a top-down picture

With a 'ring' in the config the world is cut to the inside of that closed loop of streets (+ the road,
a hedge just outside it and a little scenery), the map is cropped to it, and `ring` {cx, cz, streets} is exported
for lap timing (js/laps.js).

Scale: 1 block = 4 m on the ground, 1 block per floor for buildings, 1 block = 5 m of elevation.
Output layers (one byte per column, row-major z * sizeX + x, run-length encoded + base64):
  ground  y of the surface block          surface  SURF_* kind (roads, grass, …)
  wall    WALL_* kind of a building (0 = none)      top  y of the building's highest block
  street  index into `streets` + 1 for named street columns (0 = none)
North is −z (the game's default view direction).
"""
import base64, json, math, os, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))

MAPS = {
    'nornork': {
        'name': 'Nor Nork 8 & 9',
        'bbox': (40.1690, 44.5582, 40.1778, 44.5770),  # south, west, north, east
        'relations': [18448971, 18448970],              # 9th and 8th microdistricts
        # Where the game starts: an OSM node (here HayPost 0059 near Vilnius St 95; OSM has a second node with
        # the same name near Vilnius St 6) or a building address {'street': …, 'number': …}. The three starter
        # cars park on `street`.
        # on_street: stand on that street right in front of the target instead of next to it.
        'start': {'node': 2273546159, 'street': 'Վիլնյուսի փողոց', 'on_street': True},
        # The world is the area inside this closed ring of streets (Vilnius + Minsk around both districts), cut
        # out with a hedge just outside the road. The ring road is widened and its height smoothed for speed.
        # Ways in driving order; each must connect to the next.
        'ring': {'ways': [686409980, 1342102798, 83717471, 1344588254, 1344588440, 26281983, 1344588255],
                 'width': 6, 'margin': 24, 'scenery': 26},  # real buildings/trees kept this far behind the hedge
        'base_elevation': 1240,                          # metres at y = 4
        'height': 48,
    },
}

M_PER_BLOCK = 4.0
M_PER_LEVEL_BLOCK = 5.0   # elevation metres per block

# Surface kinds (must match MAP_SURFACE_BLOCKS in js/mapworld.js)
SURF_GRASS, SURF_ROAD, SURF_SIDEWALK, SURF_SAND, SURF_DIRT, SURF_PARKING, SURF_PITCH, SURF_CHARGER, SURF_BOOST, SURF_STONE, SURF_OUTSIDE = range(11)
# SURF_OUTSIDE: grass beyond the ring's hedge (scenery; no animals, orbs or roads there)
# Building wall kinds (must match MAP_WALL_BLOCKS in js/mapworld.js)
WALL_PANEL, WALL_TUFF, WALL_PLASTER, WALL_STEEL, WALL_HEDGE = 1, 2, 3, 4, 5  # hedge = the ring's border

ROAD_WIDTH = {  # blocks
    'primary': 5, 'secondary': 4, 'tertiary': 4, 'residential': 3, 'unclassified': 3,
    'living_street': 3, 'service': 2, 'track': 2,
    'footway': 1, 'path': 1, 'steps': 1, 'pedestrian': 2, 'cycleway': 1,
}
ROAD_ORDER = ['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'track', 'service', 'unclassified',
              'living_street', 'residential', 'tertiary', 'secondary', 'primary']

POI_ICONS = {
    ('amenity', 'school'): '🏫', ('amenity', 'kindergarten'): '🧸', ('amenity', 'clinic'): '🏥',
    ('amenity', 'hospital'): '🏥', ('amenity', 'pharmacy'): '💊', ('amenity', 'post_office'): '📮',
    ('amenity', 'fuel'): '⛽', ('amenity', 'cafe'): '☕', ('amenity', 'restaurant'): '🍽️',
    ('amenity', 'bank'): '🏦', ('shop', 'supermarket'): '🛒', ('shop', 'convenience'): '🛒',
    ('shop', 'bakery'): '🥖', ('shop', 'greengrocer'): '🍎', ('leisure', 'playground'): '🛝',
    ('leisure', 'pitch'): '⚽', ('highway', 'bus_stop'): '🚌', ('building', 'school'): '🏫',
    ('building', 'kindergarten'): '🧸',
}
POI_DEFAULT_NAMES = {'🛝': ('Խաղահրապարակ', 'Playground'), '⚽': ('Մարզադաշտ', 'Sports pitch')}


# ---------------------------------------------------------------------------
# Download (only with --download)
# ---------------------------------------------------------------------------
def download(map_id, cfg):
    s, w, n, e = cfg['bbox']
    B = f'{s},{w},{n},{e}'
    rel = ''.join(f'relation({r});' for r in cfg['relations'])
    q = f"""[out:json][timeout:120];
({rel})->.r; .r out geom;
(
  way["building"]({B}); relation["building"]({B}); way["highway"]({B});
  way["landuse"]({B}); relation["landuse"]({B}); way["leisure"]({B}); way["natural"]({B});
  way["amenity"]({B}); way["waterway"]({B}); way["barrier"]({B});
  node["amenity"]({B}); node["shop"]({B}); node["natural"="tree"]({B}); node["highway"="bus_stop"]({B});
  node["leisure"]({B}); node["tourism"]({B}); node["historic"]({B}); node["addr:housenumber"]({B});
);
out geom;"""
    out_dir = os.path.join(HERE, map_id)
    wait = 5
    for attempt in range(8):
        try:
            req = urllib.request.Request('https://overpass-api.de/api/interpreter',
                                         data=urllib.parse.urlencode({'data': q}).encode(),
                                         headers={'User-Agent': 'turbohero-mapbuilder/1.0'})
            body = urllib.request.urlopen(req, timeout=180).read()
            json.loads(body)
            open(os.path.join(out_dir, 'osm.json'), 'wb').write(body)
            break
        except Exception as ex:
            print('overpass busy, retrying:', ex)
            time.sleep(wait)
            wait *= 2
    ny, nx = 20, 32
    pts = [(s + (n - s) * j / ny, w + (e - w) * i / nx) for j in range(ny + 1) for i in range(nx + 1)]
    elev = []
    for k in range(0, len(pts), 100):
        loc = '|'.join(f'{a:.6f},{b:.6f}' for a, b in pts[k:k + 100])
        req = urllib.request.Request('https://api.opentopodata.org/v1/srtm30m?locations=' + urllib.parse.quote(loc),
                                     headers={'User-Agent': 'turbohero-mapbuilder/1.0'})
        elev += [r['elevation'] for r in json.load(urllib.request.urlopen(req, timeout=60))['results']]
        time.sleep(1.2)
    json.dump({'lat0': s, 'lat1': n, 'lon0': w, 'lon1': e, 'ny': ny, 'nx': nx, 'elev': elev},
              open(os.path.join(out_dir, 'elevation.json'), 'w'))


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------
class Grid:
    def __init__(self, sx, sz, fill=0):
        self.sx, self.sz = sx, sz
        self.v = bytearray([fill]) * (sx * sz)

    def inside(self, x, z):
        return 0 <= x < self.sx and 0 <= z < self.sz

    def get(self, x, z):
        return self.v[z * self.sx + x]

    def set(self, x, z, val):
        if self.inside(x, z):
            self.v[z * self.sx + x] = val


def polygon_cells(poly, sx, sz):
    """Cells whose centres are inside the polygon (even-odd rule)."""
    xs = [p[0] for p in poly]
    zs = [p[1] for p in poly]
    cells = []
    for z in range(max(0, int(min(zs))), min(sz, int(max(zs)) + 1)):
        cz = z + 0.5
        crossings = []
        for i in range(len(poly)):
            (x0, z0), (x1, z1) = poly[i], poly[(i + 1) % len(poly)]
            if (z0 <= cz) != (z1 <= cz):
                crossings.append(x0 + (cz - z0) / (z1 - z0) * (x1 - x0))
        crossings.sort()
        for a, b in zip(crossings[0::2], crossings[1::2]):
            for x in range(max(0, math.ceil(a - 0.5)), min(sx, math.floor(b - 0.5) + 1)):
                cells.append((x, z))
    return cells


def line_cells(line, width, sx, sz):
    """Cells covered by a polyline drawn `width` blocks wide."""
    r = width / 2.0
    cells = set()
    for (x0, z0), (x1, z1) in zip(line, line[1:]):
        length = math.hypot(x1 - x0, z1 - z0)
        steps = max(1, int(length / 0.3))
        for i in range(steps + 1):
            t = i / steps
            px, pz = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
            for z in range(int(pz - r - 1), int(pz + r + 2)):
                for x in range(int(px - r - 1), int(px + r + 2)):
                    if 0 <= x < sx and 0 <= z < sz and math.hypot(x + 0.5 - px, z + 0.5 - pz) <= r:
                        cells.add((x, z))
    return cells


def rle_b64(data):
    """[value, run] pairs, runs as LEB128 varints, then base64."""
    out = bytearray()
    i = 0
    while i < len(data):
        v = data[i]
        j = i
        while j < len(data) and data[j] == v:
            j += 1
        run = j - i
        out.append(v)
        while True:
            b = run & 0x7f
            run >>= 7
            out.append(b | (0x80 if run else 0))
            if not run:
                break
        i = j
    return base64.b64encode(bytes(out)).decode()


def hash01(x, z, seed):
    h = (x * 374761393 + z * 668265263 + seed * 982451653) & 0xffffffff
    h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
    return ((h ^ (h >> 16)) & 0xffffff) / 0x1000000


# ---------------------------------------------------------------------------
# Conversion
# ---------------------------------------------------------------------------
def build(map_id, cfg, preview=None):
    osm = json.load(open(os.path.join(HERE, map_id, 'osm.json')))['elements']
    el = json.load(open(os.path.join(HERE, map_id, 'elevation.json')))
    s, w, n, e = cfg['bbox']
    lat_mid = (s + n) / 2
    m_lat = 111320.0
    m_lon = 111320.0 * math.cos(math.radians(lat_mid))
    sx = int(math.ceil((e - w) * m_lon / M_PER_BLOCK / 16)) * 16
    sz = int(math.ceil((n - s) * m_lat / M_PER_BLOCK / 16)) * 16
    H = cfg['height']

    def proj(lat, lon):
        return ((lon - w) * m_lon / M_PER_BLOCK, (n - lat) * m_lat / M_PER_BLOCK)

    def way_points(ele):
        return [proj(p['lat'], p['lon']) for p in ele.get('geometry', []) if p]

    def name_of(tags):
        hy = tags.get('name') or tags.get('name:hy') or ''
        en = tags.get('name:en') or ''
        return hy, en

    # --- ground from elevation (smoothed grid, bilinear) ---
    ny, nx, grid = el['ny'], el['nx'], el['elev']
    g = [[grid[j * (nx + 1) + i] for i in range(nx + 1)] for j in range(ny + 1)]
    for _ in range(2):  # soften SRTM bumps (it partly measures roofs)
        g = [[sum(g[min(ny, max(0, j + dj))][min(nx, max(0, i + di))] for dj in (-1, 0, 1) for di in (-1, 0, 1)) / 9
              for i in range(nx + 1)] for j in range(ny + 1)]
    ground = Grid(sx, sz)
    for z in range(sz):
        lat = n - (z + 0.5) * M_PER_BLOCK / m_lat
        fj = (lat - el['lat0']) / (el['lat1'] - el['lat0']) * ny
        for x in range(sx):
            lon = w + (x + 0.5) * M_PER_BLOCK / m_lon
            fi = (lon - el['lon0']) / (el['lon1'] - el['lon0']) * nx
            j0, i0 = min(ny - 1, max(0, int(fj))), min(nx - 1, max(0, int(fi)))
            tj, ti = min(1, max(0, fj - j0)), min(1, max(0, fi - i0))
            h = (g[j0][i0] * (1 - ti) * (1 - tj) + g[j0][i0 + 1] * ti * (1 - tj) +
                 g[j0 + 1][i0] * (1 - ti) * tj + g[j0 + 1][i0 + 1] * ti * tj)
            ground.set(x, z, int(min(28, max(2, round(4 + (h - cfg['base_elevation']) / M_PER_LEVEL_BLOCK)))))

    # --- the ring of streets: polyline, smoothed road height ---
    ring_cfg = cfg.get('ring')
    ring_pts, ring_ids = None, set()
    if ring_cfg:
        ways = {ele['id']: ele for ele in osm if ele['type'] == 'way'}
        chain = []
        for wid in ring_cfg['ways']:
            g = [(p['lat'], p['lon']) for p in ways[wid]['geometry']]
            if chain and g[-1] == chain[-1]:
                g.reverse()
            if chain and g[0] != chain[-1]:
                raise SystemExit(f'ring way {wid} does not connect to the previous one')
            chain += g if not chain else g[1:]
        if chain[0] != chain[-1]:
            raise SystemExit('the ring is not closed')
        ring_pts = [proj(a, b) for a, b in chain[:-1]]
        ring_ids = set(ring_cfg['ways'])
        # One sample per block along the loop; smooth the ground under it and limit the slope so the road
        # has no sudden steps (cars climb 1 block at most), then ease the ground beside it.
        samples = []
        for (x0, z0), (x1, z1) in zip(ring_pts, ring_pts[1:] + ring_pts[:1]):
            steps = max(1, int(math.hypot(x1 - x0, z1 - z0)))  # (not `n`: that is the map's north edge)
            samples += [(x0 + (x1 - x0) * i / steps, z0 + (z1 - z0) * i / steps) for i in range(steps)]
        raw = [ground.get(min(sx - 1, max(0, int(x))), min(sz - 1, max(0, int(z)))) for x, z in samples]
        N, W = len(raw), 20
        sm = [sum(raw[(i + k) % N] for k in range(-W, W + 1)) / (2 * W + 1) for i in range(N)]
        for _ in range(4):
            for i in range(N):
                sm[i] = min(sm[i], sm[i - 1] + 0.25)
            for i in range(N - 1, -1, -1):
                sm[i] = min(sm[i], sm[(i + 1) % N] + 0.25)
        buckets = {}
        for i, (x, z) in enumerate(samples):
            buckets.setdefault((int(x) // 8, int(z) // 8), []).append(i)
        road_half = ring_cfg['width'] / 2 + 1
        original = Grid(sx, sz)
        original.v[:] = ground.v
        for z in range(sz):
            for x in range(sx):
                best = None
                for bz in range(z // 8 - 2, z // 8 + 3):
                    for bx in range(x // 8 - 2, x // 8 + 3):
                        for i in buckets.get((bx, bz), ()):
                            d = math.hypot(samples[i][0] - x - 0.5, samples[i][1] - z - 0.5)
                            if best is None or d < best[0]:
                                best = (d, i)
                if best is None or best[0] > road_half + 8:
                    continue
                d, i = best
                t = 0 if d <= road_half else (d - road_half) / 8
                ground.set(x, z, int(round(sm[i] * (1 - t) + original.get(x, z) * t)))

    surface = Grid(sx, sz, SURF_GRASS)
    wall = Grid(sx, sz)
    top = Grid(sx, sz)
    street = Grid(sx, sz)

    # --- areas ---
    for ele in osm:
        t = ele.get('tags', {})
        if ele['type'] != 'way' or 'building' in t:
            continue
        kind = None
        if t.get('amenity') == 'parking' or t.get('landuse') == 'garages':
            kind = SURF_PARKING
        elif t.get('leisure') == 'playground':
            kind = SURF_SAND
        elif t.get('leisure') == 'pitch':
            kind = SURF_ROAD if t.get('surface') in ('asphalt', 'concrete', 'paved') else SURF_PITCH
        elif t.get('landuse') in ('construction', 'brownfield'):
            kind = SURF_DIRT
        elif t.get('landuse') == 'industrial':
            kind = SURF_STONE
        if kind is None:
            continue
        pts = way_points(ele)
        if len(pts) >= 3:
            for x, z in polygon_cells(pts, sx, sz):
                surface.set(x, z, kind)

    # --- roads and paths (small first, so big roads win), street names ---
    streets = []
    street_index = {}
    roads = [ele for ele in osm if ele['type'] == 'way' and ele.get('tags', {}).get('highway') in ROAD_WIDTH]
    roads.sort(key=lambda r: ROAD_ORDER.index(r['tags']['highway']) if r['tags']['highway'] in ROAD_ORDER else 0)
    named_lines = []
    for ele in roads:
        t = ele['tags']
        hw = t['highway']
        pts = way_points(ele)
        if len(pts) < 2:
            continue
        width = ring_cfg['width'] if ele['id'] in ring_ids else ROAD_WIDTH[hw]
        small = width <= 1 or hw in ('pedestrian',)
        kind = SURF_SIDEWALK if small else SURF_DIRT if hw == 'track' else SURF_ROAD
        sid = 0
        if 'name' in t and not small:
            key = t['name']
            if key not in street_index:
                street_index[key] = len(streets)
                streets.append(list(name_of(t)))
            sid = street_index[key] + 1
            named_lines.append((t['name'], width, pts))
        for x, z in line_cells(pts, width, sx, sz):
            if small and surface.get(x, z) in (SURF_ROAD, SURF_PARKING):
                continue  # a footpath never paints over a road
            surface.set(x, z, kind)
            if sid:
                street.set(x, z, sid)

    # --- keep only the inside of the ring: hedge just outside the road, scenery grass beyond ---
    keep = None
    road_band = set()
    sharp_corners = []
    if ring_pts:
        # Sharp corners of the ring (turning > 40° within ~16 blocks): no boost pads near them.
        for i in range(len(samples)):
            a = math.atan2(samples[i][1] - samples[i - 8][1], samples[i][0] - samples[i - 8][0])
            b = math.atan2(samples[(i + 8) % len(samples)][1] - samples[i][1], samples[(i + 8) % len(samples)][0] - samples[i][0])
            if abs(math.degrees(math.atan2(math.sin(b - a), math.cos(b - a)))) > 40:
                sharp_corners.append(samples[i])
        keep = Grid(sx, sz)
        for x, z in polygon_cells(ring_pts, sx, sz):
            keep.set(x, z, 1)
        closed = ring_pts + ring_pts[:1]
        road_band = line_cells(closed, ring_cfg['width'] + 4, sx, sz)        # road + verge
        hedge_band = line_cells(closed, ring_cfg['width'] + 8, sx, sz)       # + two blocks each side (no gaps)
        scenery = line_cells(closed, ring_cfg['width'] + 8 + 2 * ring_cfg['scenery'], sx, sz)  # seen, not reached
        for x, z in road_band:
            keep.set(x, z, 1)
        for z in range(sz):
            for x in range(sx):
                if keep.get(x, z):
                    continue
                street.set(x, z, 0)
                if (x, z) in hedge_band:
                    surface.set(x, z, SURF_GRASS)
                    wall.set(x, z, WALL_HEDGE)
                    top.set(x, z, min(H - 1, ground.get(x, z) + 3))  # 3 high: cars can't climb or hop it
                else:
                    surface.set(x, z, SURF_OUTSIDE)
                    if (x, z) in scenery:
                        keep.set(x, z, 2)  # 2 = scenery: buildings stay (behind the hedge), no roads

    # --- buildings ---
    def levels_of(t, area_m2):
        for key in ('building:levels',):
            try:
                return max(1, min(17, int(float(t[key].split(';')[0]))))
            except (KeyError, ValueError):
                pass
        if 'height' in t:
            try:
                return max(1, min(17, round(float(t['height'].split()[0]) / 3)))
            except ValueError:
                pass
        b = t.get('building')
        if b == 'apartments':
            return 9 if area_m2 > 500 else 5
        if b in ('garages', 'garage', 'roof', 'kiosk', 'shed', 'outbuilding'):
            return 1
        if b in ('house', 'detached'):
            return 2
        if b in ('school', 'kindergarten', 'hospital'):
            return 3
        return 5 if area_m2 > 900 else 2 if area_m2 > 150 else 1

    def wall_of(t, levels):
        b = t.get('building')
        if b in ('garages', 'garage', 'roof', 'industrial', 'retail', 'service', 'kiosk', 'shed'):
            return WALL_STEEL
        if b == 'kindergarten' or t.get('amenity') == 'kindergarten':
            return WALL_PLASTER
        if b in ('school', 'house', 'detached', 'hospital') or t.get('amenity') == 'school':
            return WALL_TUFF
        return WALL_PANEL if levels >= 5 else WALL_TUFF

    building_shapes = {}
    for ele in osm:
        t = ele.get('tags', {})
        if 'building' not in t:
            continue
        polys = []
        if ele['type'] == 'way':
            polys = [way_points(ele)]
        elif ele['type'] == 'relation':
            polys = [[proj(p['lat'], p['lon']) for p in m.get('geometry', [])] for m in ele.get('members', []) if m.get('role') == 'outer']
        for pts in polys:
            if len(pts) < 3:
                continue
            cells = polygon_cells(pts, sx, sz)
            if keep:  # nothing stands on the ring road (it is wider than the real street) or the hedge
                cells = [(x, z) for x, z in cells if keep.get(x, z) and wall.get(x, z) != WALL_HEDGE and (x, z) not in road_band]
            if not cells and keep:
                continue
            if not cells:  # tiny: one block at the centre
                cx, cz = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
                cells = [(int(cx), int(cz))] if 0 <= cx < sx and 0 <= cz < sz else []
            if not cells:
                continue
            area = len(cells) * M_PER_BLOCK * M_PER_BLOCK
            lv = levels_of(t, area)
            base = min(ground.get(x, z) for x, z in cells)
            kind = wall_of(t, lv)
            for x, z in cells:
                ground.set(x, z, base)
                wall.set(x, z, kind)
                top.set(x, z, min(H - 1, base + lv))
            building_shapes[ele['id']] = (cells, pts)

    # --- chargers at parking lots and fuel stations, boost pads on the big streets ---
    def stamp(cx, cz, w2, h2, kind, allowed):
        for z in range(int(cz) - h2 // 2, int(cz) - h2 // 2 + h2):
            for x in range(int(cx) - w2 // 2, int(cx) - w2 // 2 + w2):
                if surface.inside(x, z) and not wall.get(x, z) and surface.get(x, z) in allowed:
                    surface.set(x, z, kind)

    for ele in osm:
        t = ele.get('tags', {})
        if t.get('amenity') in ('parking', 'fuel'):
            pts = way_points(ele) if ele['type'] == 'way' else [proj(ele['lat'], ele['lon'])]
            if pts:
                cx, cz = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
                stamp(cx, cz, 3, 4, SURF_CHARGER, (SURF_PARKING, SURF_ROAD, SURF_SIDEWALK, SURF_GRASS))
    for name, width, pts in named_lines:
        if width < 4:
            continue
        travelled = 0
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            seg = math.hypot(x1 - x0, z1 - z0)
            for k in range(int(seg)):
                travelled += 1
                if travelled % 70 == 35:  # a pad across the street every 70 blocks
                    px, pz = x0 + (x1 - x0) * k / seg, z0 + (z1 - z0) * k / seg
                    if any(math.hypot(px - cx_, pz - cz_) < 20 for cx_, cz_ in sharp_corners):
                        continue  # never right before a sharp corner
                    for x, z in line_cells([(px, pz), (px + (x1 - x0) / seg * 0.5, pz + (z1 - z0) / seg * 0.5)], width, sx, sz):
                        if surface.get(x, z) == SURF_ROAD and not wall.get(x, z):
                            surface.set(x, z, SURF_BOOST)

    # --- trees: OSM trees + courtyard trees on open grass ---
    trees = []
    def near(grid, x, z, r, test):
        for dz in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if grid.inside(x + dx, z + dz) and test(grid.get(x + dx, z + dz)):
                    return True
        return False
    for ele in osm:
        if ele['type'] == 'node' and ele.get('tags', {}).get('natural') == 'tree':
            x, z = proj(ele['lat'], ele['lon'])
            trees.append([int(x), int(z)])
    for z in range(3, sz - 3):
        for x in range(3, sx - 3):
            if surface.get(x, z) not in (SURF_GRASS, SURF_OUTSIDE) or wall.get(x, z) or hash01(x, z, 7) > 0.022:
                continue
            if near(wall, x, z, 2, lambda v: v) or near(surface, x, z, 1, lambda v: v not in (SURF_GRASS, SURF_OUTSIDE)):
                continue
            trees.append([x, z])

    # --- places to show in the HUD ---
    pois = []
    for ele in osm:
        t = ele.get('tags', {})
        icon = None
        for (k, v), ic in POI_ICONS.items():
            if t.get(k) == v:
                icon = ic
                break
        if not icon:
            continue
        if ele['type'] == 'node':
            x, z = proj(ele['lat'], ele['lon'])
        else:
            pts = way_points(ele) or [proj(p['lat'], p['lon']) for m in ele.get('members', []) for p in m.get('geometry', [])]
            if not pts:
                continue
            x, z = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        if not (0 <= x < sx and 0 <= z < sz) or (keep and not keep.get(int(x), int(z))):
            continue
        hy, en = name_of(t)
        if not hy and not en:
            if icon not in POI_DEFAULT_NAMES:
                continue
            hy, en = POI_DEFAULT_NAMES[icon]
        pois.append([icon, hy, en, round(x, 1), round(z, 1)])

    # --- start: in front of the chosen building, facing it; cars on the nearest named street ---
    st = cfg['start']
    if 'node' in st:  # a map point (e.g. a post office): the building it is in, if any
        node = next(ele for ele in osm if ele['type'] == 'node' and ele['id'] == st['node'])
        tx, tz = proj(node['lat'], node['lon'])
        cells = None
        for bid, (bcells, _) in building_shapes.items():
            if any(abs(cx + 0.5 - tx) <= 1.5 and abs(cz + 0.5 - tz) <= 1.5 for cx, cz in bcells):
                cells = bcells
                break
    else:  # a building address
        home = next(ele for ele in osm if ele.get('tags', {}).get('addr:street') == st['street']
                    and ele['tags'].get('addr:housenumber') == st['number'] and ele['id'] in building_shapes)
        cells = building_shapes[home['id']][0]
        tx = tz = None
    if cells:
        bx, bz = sum(c[0] for c in cells) / len(cells) + 0.5, sum(c[1] for c in cells) / len(cells) + 0.5
        if tx is None:
            tx, tz = bx, bz
    else:
        bx, bz = tx, tz
    on_foot = (SURF_SIDEWALK, SURF_GRASS, SURF_SAND, SURF_PITCH)  # never start in the middle of a road
    def open_ground(x, z):  # on-foot ground with no building right next to it (the player is 0.6 wide)
        return (surface.inside(x, z) and surface.get(x, z) in on_foot and
                not near(wall, x, z, 1, lambda v: v))
    best = None  # the closest open ground to the target
    for z in range(int(tz) - 30, int(tz) + 31):
        for x in range(int(tx) - 30, int(tx) + 31):
            if open_ground(x, z):
                d = math.hypot(x + 0.5 - tx, z + 0.5 - tz)
                if best is None or d < best[0]:
                    best = (d, x + 0.5, z + 0.5)
    _, startx, startz = best
    if st.get('on_street'):  # the closest column of that street (with room around it) to the target
        sid = street_index.get(st['street'], -1) + 1
        best = None
        for z in range(int(tz) - 40, int(tz) + 41):
            for x in range(int(tx) - 40, int(tx) + 41):
                if (street.inside(x, z) and street.get(x, z) == sid and not wall.get(x, z)
                        and not near(wall, x, z, 1, lambda v: v)):
                    d = math.hypot(x + 0.5 - tx, z + 0.5 - tz)
                    if best is None or d < best[0]:
                        best = (d, x + 0.5, z + 0.5)
        if best:
            _, startx, startz = best
            bx, bz = startx, startz  # (no stepping back)
    # Step back from the building / spot (up to 5 blocks, staying on foot ground) so it fills the view.
    ax, az = startx - bx, startz - bz
    al = math.hypot(ax, az)
    ax, az = (ax / al, az / al) if al else (0, 0)
    for step in (range(5) if al else ()):
        nx_, nz_ = startx + ax, startz + az
        if not open_ground(int(nx_), int(nz_)):
            break
        startx, startz = nx_, nz_
    trees = [t for t in trees if math.hypot(t[0] + 0.5 - startx, t[1] + 0.5 - startz) > 3]  # no tree on the start
    start = {'x': round(startx, 2), 'z': round(startz, 2), 'yaw': round(math.atan2(-(tx - startx), -(tz - startz)), 3)}  # facing the target

    best = None
    for name, width, line in named_lines:
        if name != st['street']:
            continue
        for (x0, z0), (x1, z1) in zip(line, line[1:]):
            seg = math.hypot(x1 - x0, z1 - z0) or 1
            u = max(0, min(1, ((startx - x0) * (x1 - x0) + (startz - z0) * (z1 - z0)) / seg / seg))
            px, pz = x0 + (x1 - x0) * u, z0 + (z1 - z0) * u
            d = math.hypot(px - startx, pz - startz)
            if best is None or d < best[0]:
                best = (d, px, pz, (x1 - x0) / seg, (z1 - z0) / seg)
    _, px, pz, dx, dz = best
    # Park the cars a little way along the street (whichever direction has road), not on top of the start.
    def road_at(x, z):
        return surface.inside(int(x), int(z)) and surface.get(int(x), int(z)) == SURF_ROAD and not wall.get(int(x), int(z))
    for sign in (1, -1):
        offsets = [sign * k for k in (8, 15, 22)]
        if all(road_at(px + dx * k, pz + dz * k) for k in offsets):
            break
    car_yaw = round(math.atan2(-dx * sign, -dz * sign), 3)
    cars = [[round(px + dx * k, 2), round(pz + dz * k, 2), car_yaw] for k in offsets]
    px, pz = px + dx * offsets[1], pz + dz * offsets[1]  # (keeps boost pads away from the parked cars)
    # No boost pads right where the cars are parked or where the player starts.
    for z in range(sz):
        for x in range(sx):
            if surface.get(x, z) == SURF_BOOST and (math.hypot(x - px, z - pz) < 22 or math.hypot(x - startx, z - startz) < 12):
                surface.set(x, z, SURF_ROAD)

    # --- crop to the ring (plus a little scenery), sizes in whole chunks ---
    ring_out = None
    if keep:
        xs = [x for z in range(sz) for x in range(sx) if keep.get(x, z) == 1]
        zs = [z for z in range(sz) for x in range(sx) if keep.get(x, z) == 1]
        m = ring_cfg['margin']
        ox, oz = max(0, min(xs) - m), max(0, min(zs) - m)
        nsx = min(sx - ox, (max(xs) + m - ox + 16) // 16 * 16)
        nsz = min(sz - oz, (max(zs) + m - oz + 16) // 16 * 16)
        nsx -= nsx % 16
        nsz -= nsz % 16
        def crop(grid):
            out_ = Grid(nsx, nsz)
            for z in range(nsz):
                out_.v[z * nsx:(z + 1) * nsx] = grid.v[(z + oz) * sx + ox:(z + oz) * sx + ox + nsx]
            return out_
        keep_cells = [(x, z) for z in range(sz) for x in range(sx) if keep.get(x, z) == 1 and not wall.get(x, z)]
        cx = sum(c[0] for c in keep_cells) / len(keep_cells) + 0.5
        cz = sum(c[1] for c in keep_cells) / len(keep_cells) + 0.5
        if keep.get(int(cx), int(cz)) != 1:
            raise SystemExit('ring centre is outside the ring: pick a centre point by hand')
        ring_streets = sorted({street.get(int(x), int(z)) for x, z in ring_pts if street.get(int(x), int(z))})
        ground, surface, wall, top, street = crop(ground), crop(surface), crop(wall), crop(top), crop(street)
        sx, sz = nsx, nsz
        trees = [[x - ox, z - oz] for x, z in trees if 0 <= x - ox < sx and 0 <= z - oz < sz]
        pois = [p[:3] + [round(p[3] - ox, 1), round(p[4] - oz, 1)] for p in pois]
        start = {'x': round(start['x'] - ox, 2), 'z': round(start['z'] - oz, 2), 'yaw': start['yaw']}
        startx, startz = startx - ox, startz - oz
        cars = [[round(x - ox, 2), round(z - oz, 2), yaw] for x, z, yaw in cars]
        ring_out = {'cx': round(cx - ox, 1), 'cz': round(cz - oz, 1), 'streets': ring_streets, 'origin': [ox, oz]}

    data = {
        'id': map_id, 'name': cfg['name'],
        'attribution': 'Map data © OpenStreetMap contributors (ODbL) · Elevation: SRTM (NASA)',
        'sizeX': sx, 'sizeZ': sz, 'height': H, 'metersPerBlock': M_PER_BLOCK,
        'start': start, 'cars': cars, 'streets': streets, 'pois': pois, 'trees': trees, 'ring': ring_out,
        'layers': {k: rle_b64(v.v) for k, v in
                   (('ground', ground), ('surface', surface), ('wall', wall), ('top', top), ('street', street))},
    }
    var = 'MAP_' + map_id.upper()
    js = ("'use strict';\n"
          f"/* {cfg['name']}: generated by tools/maps/build_map.py from OpenStreetMap and SRTM data. Do not edit by hand.\n"
          " * Map data © OpenStreetMap contributors, available under the Open Database License (ODbL). */\n"
          f"const {var} = " + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ";\n")
    out = os.path.join(ROOT, 'js', 'maps', map_id + '.js')
    open(out, 'w', encoding='utf-8').write(js)
    print(f'{out}: {len(js) // 1024} KB, {sx}×{sz} blocks, {len(building_shapes)} buildings, '
          f'{len(streets)} streets, {len(pois)} places, {len(trees)} trees, start {start}')

    if preview:
        from PIL import Image
        colors = {SURF_GRASS: (95, 170, 70), SURF_ROAD: (60, 60, 66), SURF_SIDEWALK: (150, 150, 155), SURF_SAND: (230, 210, 150),
                  SURF_DIRT: (140, 100, 70), SURF_PARKING: (80, 80, 90), SURF_PITCH: (70, 190, 90), SURF_CHARGER: (40, 255, 120),
                  SURF_BOOST: (255, 160, 20), SURF_STONE: (130, 130, 136), SURF_OUTSIDE: (70, 120, 60)}
        wall_colors = {WALL_PANEL: (225, 225, 230), WALL_TUFF: (215, 140, 110), WALL_PLASTER: (250, 215, 90), WALL_STEEL: (160, 170, 185),
                       WALL_HEDGE: (30, 90, 30)}
        img = Image.new('RGB', (sx, sz))
        px_ = img.load()
        for z in range(sz):
            for x in range(sx):
                if wall.get(x, z):
                    c = wall_colors[wall.get(x, z)]
                    k = 0.6 + 0.4 * (top.get(x, z) - ground.get(x, z)) / 17
                    px_[x, z] = tuple(int(v * k) for v in c)
                else:
                    shade = 0.7 + 0.3 * ground.get(x, z) / 28
                    px_[x, z] = tuple(int(v * shade) for v in colors[surface.get(x, z)])
        for tx, tz in trees:
            if 0 <= tx < sx and 0 <= tz < sz:
                px_[tx, tz] = (20, 100, 30)
        px_[int(startx), int(startz)] = (255, 0, 255)
        img.resize((sx * 3, sz * 3), Image.NEAREST).save(preview)
        print('preview', preview)


if __name__ == '__main__':
    map_id = sys.argv[1] if len(sys.argv) > 1 else 'nornork'
    cfg = MAPS[map_id]
    if '--download' in sys.argv:
        download(map_id, cfg)
    preview = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
    build(map_id, cfg, preview)
