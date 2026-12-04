#!/usr/bin/env node
'use strict';
/*
 * Turns real map data into a block world for the game (a developer tool: the game itself never
 * downloads anything; it only loads the generated js/maps/<id>.js). Plain Node, no packages.
 *
 * Data:
 *   - OpenStreetMap (© OpenStreetMap contributors, ODbL): buildings with floor counts, streets,
 *     footpaths, parking, playgrounds, pitches, schools, shops, bus stops, trees.
 *   - SRTM 30 m elevation (NASA, public domain) via OpenTopoData.
 * Google / Yandex maps are NOT used: their terms forbid copying map data.
 *
 * Usage:
 *   node tools/maps/build_map.js nornork                    # convert the saved raw data
 *   node tools/maps/build_map.js nornork --download         # fetch fresh raw data first (be gentle)
 *   node tools/maps/build_map.js nornork --preview out.png  # also draw a top-down picture
 *
 * The world is the inside of the closed street loops in `rings`, plus the `connectors` (streets that join
 * the loops): roads widened and their height smoothed, a hedge just outside them and a little scenery behind it.
 * The map is cropped to that. `rings` [{id, name, cx, cz, streets}] is exported for lap timing (js/laps.js).
 *
 * Scale: 1 block = 4 m on the ground, 1 block per floor for buildings, 1 block = 5 m of elevation.
 * Output layers (one byte per column, row-major z * sizeX + x, run-length encoded + base64):
 *   ground  y of the surface block          surface  SURF_* kind (roads, grass, …)
 *   wall    WALL_* kind of a building (0 = none)      top  y of the building's highest block
 *   street  index into `streets` + 1 for named street columns (0 = none)
 * North is −z (the game's default view direction).
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAPS = {
  nornork: {
    name: 'Nor Nork 5, 7, 8 & 9',
    // south, west, north, east of the original area. It fixes the block grid: never change it, or everything
    // moves and players' builds land in the wrong place. To grow the map use `extraNorth` (blocks).
    bbox: [40.1690, 44.5582, 40.1778, 44.5770],
    extraNorth: 352,
    relations: [18448971, 18448970, 18448969, 18448963],  // 9th, 8th, 7th and 5th microdistricts
    // Where the game starts: an OSM node (here HayPost 0059 near Vilnius St 95; OSM has a second node with the
    // same name near Vilnius St 6) or a building address {street, number}. The three starter cars park on `street`.
    // onStreet: stand on that street right in front of the target instead of next to it.
    start: { node: 2273546159, street: 'Վիլնյուսի փողոց', onStreet: true },
    // Closed loops of streets. Ways in driving order; each must connect to the next. An unnamed way of a loop
    // (a roundabout, a slip road) counts as the named street before it.
    rings: [
      { id: 'n89', name: 'Nor Nork', ways: [686409980, 1342102798, 83717471, 1344588254, 1344588440, 26281983, 1344588255] },  // Vilnius + Minsk
      { id: 'n7', name: 'the 7th block', ways: [30096057, 1043336719, 1043336720, 561530653, 83715602] },  // Hunan Avetisyan + Davit Bek
      { id: 'n5', name: 'the 5th block', ways: [  // Davit Bek + Badal Muradyan + Tevosyan + Galshoyan + Artem Mikoyan
        952393206, 533227163, 533153973, 83715598,  // Davit Bek, Badal Muradyan (north)
        689595373, 533227167, 83715612,             // roundabout, Tevosyan, the slip road down to Galshoyan
        760455541, 1365840038, 1365840039, 760458950, 423490652, 1365840026, 1365840037, 1365840021, 1365840036,
        1365840035, 1365840033, 1365840012, 1365840011,  // Galshoyan (east side) down to Artem Mikoyan
        533227165, 1368166222, 1368166223, 1280699777, 1344588272, 1344588269, 30096085,  // Galshoyan round the south
        1280699779, 1342533928,                     // roundabout
        1255445987, 1368007822, 1368007821, 125669279,  // Artem Mikoyan back to Davit Bek
      ] },
    ],
    // Streets joining the loops; each end must be a point of a ring.
    connectors: [
      { ways: [663238571] },                                      // Vilnius St: main loop – 7th block
      { ways: [1344588257, 1342533924, 30096193, 1255488201] },  // Davit Bek: 7th block – 5th block
      { ways: [1259709356, 125454368] },                          // Professor Mkrtchyan St: main loop – 5th block
    ],
    roadWidth: 6, margin: 24, scenery: 26,      // real buildings/trees are kept this far behind the hedge
    baseElevation: 1240,                        // metres at y = 4
    height: 64,
  },
};

const M_PER_BLOCK = 4;
const M_PER_LEVEL_BLOCK = 5;   // elevation metres per block
const M_LAT = 111320;          // metres per degree of latitude
const ELEV_NY = 20, ELEV_NX = 32;  // elevation samples over `bbox` (extraNorth adds rows at the same spacing)
const USER_AGENT = 'turbohero-mapbuilder/1.0';

// Surface kinds (must match MAP_SURFACE_BLOCKS in js/mapworld.js)
const SURF_GRASS = 0, SURF_ROAD = 1, SURF_SIDEWALK = 2, SURF_SAND = 3, SURF_DIRT = 4, SURF_PARKING = 5,
  SURF_PITCH = 6, SURF_CHARGER = 7, SURF_BOOST = 8, SURF_STONE = 9,
  SURF_OUTSIDE = 10;  // grass beyond the hedge (scenery; no animals, orbs or roads there)
// Building wall kinds (must match MAP_WALL_BLOCKS in js/mapworld.js)
const WALL_PANEL = 1, WALL_TUFF = 2, WALL_PLASTER = 3, WALL_STEEL = 4, WALL_HEDGE = 5;  // hedge = the border

const ROAD_WIDTH = {  // blocks
  primary: 5, secondary: 4, tertiary: 4, residential: 3, unclassified: 3, living_street: 3, service: 2, track: 2,
  footway: 1, path: 1, steps: 1, pedestrian: 2, cycleway: 1,
};
const ROAD_ORDER = ['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'track', 'service', 'unclassified',
  'living_street', 'residential', 'tertiary', 'secondary', 'primary'];

const POI_ICONS = [
  ['amenity', 'school', '🏫'], ['amenity', 'kindergarten', '🧸'], ['amenity', 'clinic', '🏥'],
  ['amenity', 'hospital', '🏥'], ['amenity', 'pharmacy', '💊'], ['amenity', 'post_office', '📮'],
  ['amenity', 'fuel', '⛽'], ['amenity', 'cafe', '☕'], ['amenity', 'restaurant', '🍽️'],
  ['amenity', 'bank', '🏦'], ['shop', 'supermarket', '🛒'], ['shop', 'convenience', '🛒'],
  ['shop', 'bakery', '🥖'], ['shop', 'greengrocer', '🍎'], ['leisure', 'playground', '🛝'],
  ['leisure', 'pitch', '⚽'], ['highway', 'bus_stop', '🚌'], ['building', 'school', '🏫'],
  ['building', 'kindergarten', '🧸'],
];
const POI_DEFAULT_NAMES = { '🛝': ['Խաղահրապարակ', 'Playground'], '⚽': ['Մարզադաշտ', 'Sports pitch'] };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const decimals = (v, n) => +v.toFixed(n);
const average = list => list.reduce((a, b) => a + b, 0) / list.length;
const dist = (dx, dz) => Math.hypot(dx, dz);
const mod = (i, n) => ((i % n) + n) % n;

/** Rounds halves to the even number (keeps the terrain the same as the first version of this tool). */
function roundEven(v) {
  const f = Math.floor(v), d = v - f;
  return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 ? f + 1 : f;
}

class Grid {
  constructor(sx, sz, fill = 0) {
    this.sx = sx;
    this.sz = sz;
    this.v = new Uint8Array(sx * sz).fill(fill);
  }
  inside(x, z) { return x >= 0 && x < this.sx && z >= 0 && z < this.sz; }
  get(x, z) { return this.v[z * this.sx + x]; }
  set(x, z, value) { if (this.inside(x, z)) this.v[z * this.sx + x] = value; }
}

/** Cells [x, z] whose centres are inside the polygon (even-odd rule). */
function polygonCells(poly, sx, sz) {
  const zs = poly.map(p => p[1]);
  const cells = [];
  const z1 = Math.min(sz, Math.trunc(Math.max(...zs)) + 1);
  for (let z = Math.max(0, Math.trunc(Math.min(...zs))); z < z1; z++) {
    const cz = z + 0.5;
    const crossings = [];
    poly.forEach(([ax, az], i) => {
      const [bx, bz] = poly[(i + 1) % poly.length];
      if ((az <= cz) !== (bz <= cz)) crossings.push(ax + (cz - az) / (bz - az) * (bx - ax));
    });
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const end = Math.min(sx, Math.floor(crossings[k + 1] - 0.5) + 1);
      for (let x = Math.max(0, Math.ceil(crossings[k] - 0.5)); x < end; x++) cells.push([x, z]);
    }
  }
  return cells;
}

/** Cells [x, z] covered by a polyline drawn `width` blocks wide. */
function lineCells(line, width, sx, sz) {
  const r = width / 2;
  const found = new Set();
  for (let k = 0; k + 1 < line.length; k++) {
    const [x0, z0] = line[k], [x1, z1] = line[k + 1];
    const steps = Math.max(1, Math.trunc(dist(x1 - x0, z1 - z0) / 0.3));
    for (let i = 0; i <= steps; i++) {
      const px = x0 + (x1 - x0) * i / steps, pz = z0 + (z1 - z0) * i / steps;
      for (let z = Math.max(0, Math.trunc(pz - r - 1)); z < Math.min(sz, Math.trunc(pz + r + 2)); z++) {
        for (let x = Math.max(0, Math.trunc(px - r - 1)); x < Math.min(sx, Math.trunc(px + r + 2)); x++) {
          if (dist(x + 0.5 - px, z + 0.5 - pz) <= r) found.add(z * sx + x);
        }
      }
    }
  }
  return Array.from(found, i => [i % sx, Math.floor(i / sx)]);
}

/** [value, run] pairs, runs as LEB128 varints, then base64. */
function rleBase64(data) {
  const out = [];
  for (let i = 0; i < data.length;) {
    let j = i;
    while (j < data.length && data[j] === data[i]) j++;
    out.push(data[i]);
    let run = j - i;
    do {
      out.push((run & 0x7f) | (run > 0x7f ? 0x80 : 0));
      run >>>= 7;
    } while (run);
    i = j;
  }
  return Buffer.from(out).toString('base64');
}

function hash01(x, z, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 982451653)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) & 0xffffff) / 0x1000000;
}

/** Is there a cell within r of (x, z) whose value passes the test? */
function near(grid, x, z, r, test) {
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (grid.inside(x + dx, z + dz) && test(grid.get(x + dx, z + dz))) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Download (only with --download)
// ---------------------------------------------------------------------------
async function download(cfg, dir) {
  const [s, w, n, e] = cfg.bbox;
  const B = [s, w, n + (cfg.extraNorth || 0) * M_PER_BLOCK / M_LAT, e].map(v => v.toFixed(6)).join(',');
  const query = `[out:json][timeout:120];
(${cfg.relations.map(r => `relation(${r});`).join('')})->.r; .r out geom;
(
  way["building"](${B}); relation["building"](${B}); way["highway"](${B});
  way["landuse"](${B}); relation["landuse"](${B}); way["leisure"](${B}); way["natural"](${B});
  way["amenity"](${B}); way["waterway"](${B}); way["barrier"](${B});
  node["amenity"](${B}); node["shop"](${B}); node["natural"="tree"](${B}); node["highway"="bus_stop"](${B});
  node["leisure"](${B}); node["tourism"](${B}); node["historic"](${B}); node["addr:housenumber"](${B});
);
out geom;`;
  let body = null;
  for (let attempt = 0, wait = 10; attempt < 7 && !body; attempt++, wait *= 2) {
    try {
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST', body: new URLSearchParams({ data: query }),
        headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(180000),
      });
      const text = await res.text();
      const json = JSON.parse(text);
      if (!res.ok || json.remark || !json.elements.length) throw new Error(json.remark || 'HTTP ' + res.status);
      body = text;
    } catch (ex) {
      console.log('overpass busy, retrying:', ex.message);
      await sleep(wait * 1000);
    }
  }
  if (!body) throw new Error('could not download the map data');

  // The same spacing as the original area, with extra rows to the north.
  const rowLat = (n - s) / ELEV_NY;
  const ny = ELEV_NY + Math.ceil((cfg.extraNorth || 0) * M_PER_BLOCK / M_LAT / rowLat);
  const points = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= ELEV_NX; i++) points.push((s + rowLat * j).toFixed(6) + ',' + (w + (e - w) * i / ELEV_NX).toFixed(6));
  }
  const elev = [];
  for (let k = 0; k < points.length; k += 100) {
    const res = await fetch('https://api.opentopodata.org/v1/srtm30m?locations=' +
      encodeURIComponent(points.slice(k, k + 100).join('|')), { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) throw new Error('elevation: HTTP ' + res.status);
    elev.push(...(await res.json()).results.map(r => r.elevation));
    await sleep(1200);
  }
  if (elev.length !== points.length || elev.some(v => typeof v !== 'number')) throw new Error('elevation data has gaps');

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'osm.json'), body);
  fs.writeFileSync(path.join(dir, 'elevation.json'),
    JSON.stringify({ lat0: s, lat1: s + rowLat * ny, lon0: w, lon1: e, ny, nx: ELEV_NX, elev }));
}

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------
/** The closed loop / line through OSM ways given in driving order: [[lat, lon], …]. */
function chainWays(ids, ways) {
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const parts = ids.map(id => {
    if (!ways.has(id)) throw new Error(`way ${id} is missing from the data`);
    return ways.get(id).geometry.map(p => [p.lat, p.lon]);
  });
  const chain = [];
  for (const [k, part] of parts.entries()) {
    const last = chain[chain.length - 1];
    if (last && same(part[part.length - 1], last)) part.reverse();
    if (last && !same(part[0], last)) throw new Error(`way ${ids[k]} does not connect to the previous one`);
    chain.push(...(last ? part.slice(1) : part));
  }
  return { chain, closed: same(chain[0], chain[chain.length - 1]) };
}

/** Points one block apart along a polyline (without its last point). */
function samplesAlong(line) {
  const out = [];
  for (let k = 0; k + 1 < line.length; k++) {
    const [x0, z0] = line[k], [x1, z1] = line[k + 1];
    const steps = Math.max(1, Math.trunc(dist(x1 - x0, z1 - z0)));
    for (let i = 0; i < steps; i++) out.push([x0 + (x1 - x0) * i / steps, z0 + (z1 - z0) * i / steps]);
  }
  return out;
}

const SMOOTH = 20;       // half-width of the height moving average along a road
const MAX_SLOPE = 0.25;  // blocks up per block driven
const EASE = 8;          // the ground this far beside the road eases toward its height

/** Smoothed height of a closed loop: moving average, then no slope above MAX_SLOPE. */
function ringHeights(raw) {
  const n = raw.length;
  const h = raw.map((_, i) => {
    let sum = 0;
    for (let k = -SMOOTH; k <= SMOOTH; k++) sum += raw[mod(i + k, n)];
    return sum / (2 * SMOOTH + 1);
  });
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < n; i++) h[i] = Math.min(h[i], h[mod(i - 1, n)] + MAX_SLOPE);
    for (let i = n - 1; i >= 0; i--) h[i] = Math.min(h[i], h[(i + 1) % n] + MAX_SLOPE);
  }
  return h;
}

/** Smoothed height of a connector, from height a to height b, so it meets both loops without a step. */
function connectorHeights(raw, a, b) {
  const n = raw.length;
  if (Math.abs(b - a) > MAX_SLOPE * (n - 1)) throw new Error('a connector is too steep');
  const h = raw.map((_, i) => average(raw.slice(Math.max(0, i - SMOOTH), i + SMOOTH + 1)));
  // Stay inside the slopes reachable from both ends: that pins the ends and limits the slope everywhere.
  for (let i = 0; i < n; i++) {
    const lo = Math.max(a - MAX_SLOPE * i, b - MAX_SLOPE * (n - 1 - i));
    const hi = Math.min(a + MAX_SLOPE * i, b + MAX_SLOPE * (n - 1 - i));
    h[i] = clamp(h[i], lo, hi);
  }
  for (let i = 1; i < n; i++) h[i] = clamp(h[i], h[i - 1] - MAX_SLOPE, h[i - 1] + MAX_SLOPE);
  return h;
}

/** Pure conversion (no files, no network): raw OSM elements + elevation grid → the map object the game loads. */
function buildMap(mapId, cfg, osm, el) {
  const [s, w, n, e] = cfg.bbox;
  const extra = cfg.extraNorth || 0;
  const H = cfg.height;
  const mLon = M_LAT * Math.cos((s + n) / 2 * Math.PI / 180);
  let sx = Math.ceil((e - w) * mLon / M_PER_BLOCK / 16) * 16;
  let sz = Math.ceil((n - s) * M_LAT / M_PER_BLOCK / 16) * 16 + extra;

  const proj = p => [(p.lon - w) * mLon / M_PER_BLOCK, (n - p.lat) * M_LAT / M_PER_BLOCK + extra];
  const wayPoints = ele => (ele.geometry || []).filter(Boolean).map(proj);
  const nameOf = t => [t.name || t['name:hy'] || '', t['name:en'] || ''];
  const centre = pts => [average(pts.map(p => p[0])), average(pts.map(p => p[1]))];
  const tagsOf = ele => ele.tags || {};

  // --- ground from elevation (smoothed grid, bilinear) ---
  const { ny, nx } = el;
  let g = [];
  for (let j = 0; j <= ny; j++) g.push(el.elev.slice(j * (nx + 1), (j + 1) * (nx + 1)));
  for (let pass = 0; pass < 2; pass++) {  // soften SRTM bumps (it partly measures roofs)
    g = g.map((row, j) => row.map((_, i) => {
      let sum = 0;
      for (const dj of [-1, 0, 1]) for (const di of [-1, 0, 1]) sum += g[clamp(j + dj, 0, ny)][clamp(i + di, 0, nx)];
      return sum / 9;
    }));
  }
  let ground = new Grid(sx, sz);
  for (let z = 0; z < sz; z++) {
    const lat = n - (z - extra + 0.5) * M_PER_BLOCK / M_LAT;
    const fj = (lat - el.lat0) / (el.lat1 - el.lat0) * ny;
    for (let x = 0; x < sx; x++) {
      const fi = (w + (x + 0.5) * M_PER_BLOCK / mLon - el.lon0) / (el.lon1 - el.lon0) * nx;
      const j0 = clamp(Math.trunc(fj), 0, ny - 1), i0 = clamp(Math.trunc(fi), 0, nx - 1);
      const tj = clamp(fj - j0, 0, 1), ti = clamp(fi - i0, 0, 1);
      const h = g[j0][i0] * (1 - ti) * (1 - tj) + g[j0][i0 + 1] * ti * (1 - tj) +
        g[j0 + 1][i0] * (1 - ti) * tj + g[j0 + 1][i0 + 1] * ti * tj;
      ground.set(x, z, clamp(roundEven(4 + (h - cfg.baseElevation) / M_PER_LEVEL_BLOCK), 2, cfg.height - 4));
    }
  }

  // --- the loops and the streets joining them: one sample per block, smoothed road height ---
  const ways = new Map(osm.filter(ele => ele.type === 'way').map(ele => [ele.id, ele]));
  const groundAt = ([x, z]) => ground.get(clamp(Math.trunc(x), 0, sx - 1), clamp(Math.trunc(z), 0, sz - 1));
  const roads = [];  // { pts (closed for a ring), samples, heights, ring }
  for (const ring of cfg.rings) {
    const { chain, closed } = chainWays(ring.ways, ways);
    if (!closed) throw new Error(`ring ${ring.id} is not closed`);
    const pts = chain.map(([lat, lon]) => proj({ lat, lon }));
    const samples = samplesAlong(pts);
    roads.push({ pts, samples, heights: ringHeights(samples.map(groundAt)), ring });
  }
  const rings = roads.slice();
  const junctions = [];
  for (const connector of cfg.connectors || []) {
    const pts = chainWays(connector.ways, ways).chain.map(([lat, lon]) => proj({ lat, lon }));
    const samples = samplesAlong(pts);
    samples.push(pts[pts.length - 1]);
    const ends = [pts[0], pts[pts.length - 1]].map(([x, z]) => {
      for (const road of rings) {
        const i = road.samples.findIndex(p => p[0] === x && p[1] === z);
        if (i >= 0) return road.heights[i];
      }
      throw new Error('a connector does not end on a ring');
    });
    junctions.push(pts[0], pts[pts.length - 1]);
    roads.push({ pts, samples, heights: connectorHeights(samples.map(groundAt), ends[0], ends[1]), ring: null });
  }
  const roadIds = new Set([...cfg.rings, ...(cfg.connectors || [])].flatMap(r => r.ways));
  {
    // Level the ground under the roads and ease it beside them.
    const all = roads.flatMap(r => r.samples.map((p, i) => [p[0], p[1], r.heights[i]]));
    const buckets = new Map();
    const bucket = (bx, bz) => bx * 10000 + bz;
    for (const p of all) {
      const key = bucket(Math.trunc(p[0]) >> 3, Math.trunc(p[1]) >> 3);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(p);
    }
    const half = cfg.roadWidth / 2 + 1;
    for (let z = 0; z < sz; z++) {
      for (let x = 0; x < sx; x++) {
        let best = null, d = Infinity;
        for (let bz = (z >> 3) - 2; bz <= (z >> 3) + 2; bz++) {
          for (let bx = (x >> 3) - 2; bx <= (x >> 3) + 2; bx++) {
            for (const p of buckets.get(bucket(bx, bz)) || []) {
              const pd = dist(p[0] - x - 0.5, p[1] - z - 0.5);
              if (pd < d) {
                best = p;
                d = pd;
              }
            }
          }
        }
        if (!best || d > half + EASE) continue;
        const t = d <= half ? 0 : (d - half) / EASE;
        ground.set(x, z, roundEven(best[2] * (1 - t) + ground.get(x, z) * t));
      }
    }
  }

  let surface = new Grid(sx, sz, SURF_GRASS);
  let wall = new Grid(sx, sz);
  let top = new Grid(sx, sz);
  let street = new Grid(sx, sz);

  // --- areas ---
  for (const ele of osm) {
    const t = tagsOf(ele);
    if (ele.type !== 'way' || 'building' in t) continue;
    let kind = null;
    if (t.amenity === 'parking' || t.landuse === 'garages') kind = SURF_PARKING;
    else if (t.leisure === 'playground') kind = SURF_SAND;
    else if (t.leisure === 'pitch') kind = ['asphalt', 'concrete', 'paved'].includes(t.surface) ? SURF_ROAD : SURF_PITCH;
    else if (['construction', 'brownfield'].includes(t.landuse)) kind = SURF_DIRT;
    else if (t.landuse === 'industrial') kind = SURF_STONE;
    if (kind === null) continue;
    const pts = wayPoints(ele);
    if (pts.length >= 3) for (const [x, z] of polygonCells(pts, sx, sz)) surface.set(x, z, kind);
  }

  // --- roads and paths (small first, so big roads win), street names ---
  const streets = [];
  const streetIndex = new Map();
  const namedLines = [];
  const highways = osm.filter(ele => ele.type === 'way' && Object.hasOwn(ROAD_WIDTH, tagsOf(ele).highway || ''));
  highways.sort((a, b) => ROAD_ORDER.indexOf(a.tags.highway) - ROAD_ORDER.indexOf(b.tags.highway));
  for (const ele of highways) {
    const t = ele.tags, hw = t.highway;
    const pts = wayPoints(ele);
    if (pts.length < 2) continue;
    const width = roadIds.has(ele.id) ? cfg.roadWidth : ROAD_WIDTH[hw];
    const small = width <= 1 || hw === 'pedestrian';
    const kind = small ? SURF_SIDEWALK : hw === 'track' ? SURF_DIRT : SURF_ROAD;
    let sid = 0;
    if ('name' in t && !small) {
      if (!streetIndex.has(t.name)) {
        streetIndex.set(t.name, streets.length);
        streets.push(nameOf(t));
      }
      sid = streetIndex.get(t.name) + 1;
      namedLines.push({ name: t.name, width, pts });
    }
    for (const [x, z] of lineCells(pts, width, sx, sz)) {
      if (small && [SURF_ROAD, SURF_PARKING].includes(surface.get(x, z))) continue;  // a footpath never paints over a road
      surface.set(x, z, kind);
      if (sid) street.set(x, z, sid);
    }
  }

  // A loop's columns belong to its own streets, also where another street crosses or joins it (lap timing needs that).
  // An unnamed way of a loop (a roundabout, a slip road) belongs to the named street before it.
  let ringId = new Grid(sx, sz);
  for (const [ringIndex, road] of rings.entries()) {
    const { ring } = road;
    const named = ring.ways.map(id => streetIndex.has(tagsOf(ways.get(id)).name) ? streetIndex.get(ways.get(id).tags.name) + 1 : 0);
    if (!named.some(Boolean)) throw new Error(`ring ${ring.id} has no named street`);
    const idOf = k => named[k] || idOf(mod(k - 1, named.length));
    road.streetIds = new Set(named.filter(Boolean));
    road.wayCells = new Grid(sx, sz);
    ring.ways.forEach((id, k) => {
      for (const [x, z] of lineCells(wayPoints(ways.get(id)), cfg.roadWidth, sx, sz)) {
        road.wayCells.set(x, z, 1);
        ringId.set(x, z, ringIndex + 1);
        if (!road.streetIds.has(street.get(x, z))) street.set(x, z, idOf(k));
      }
    });
  }
  // A street inside a loop with the same name as one of the loop's own streets (part of Artem Mikoyan runs through
  // the 5th block) gets an entry of its own, so it is no lap shortcut.
  for (const road of rings) {
    const inner = new Map();  // loop street id → id of the inner entry
    for (const [x, z] of polygonCells(road.pts.slice(0, -1), sx, sz)) {
      const sid = street.get(x, z);
      if (!road.streetIds.has(sid) || road.wayCells.get(x, z)) continue;
      if (!inner.has(sid)) {
        streets.push(streets[sid - 1].slice());
        inner.set(sid, streets.length);
      }
      street.set(x, z, inner.get(sid));
    }
  }
  if (streets.length > 255) throw new Error('too many streets for one byte');

  // --- keep the inside of the loops and the connectors: hedge just outside the road, scenery grass beyond ---
  // Places without boost pads: sharp corners (turning > 40° within ~16 blocks) and junctions with connectors.
  const sharpCorners = junctions.slice();
  for (const { samples } of rings) {
    const at = i => samples[mod(i, samples.length)];
    samples.forEach((p, i) => {
      const a = Math.atan2(p[1] - at(i - 8)[1], p[0] - at(i - 8)[0]);
      const b = Math.atan2(at(i + 8)[1] - p[1], at(i + 8)[0] - p[0]);
      if (Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) > 40 * Math.PI / 180) sharpCorners.push(p);
    });
  }
  const keep = new Grid(sx, sz);  // 1 = play area, 2 = scenery (buildings stay, no roads)
  const roadBand = new Grid(sx, sz), hedgeBand = new Grid(sx, sz), sceneryBand = new Grid(sx, sz);
  for (const road of roads) {
    const band = lineCells(road.pts, cfg.roadWidth + 4, sx, sz);  // road + verge
    road.cells = new Grid(sx, sz);  // everything inside this loop
    if (road.ring) for (const [x, z] of polygonCells(road.pts.slice(0, -1), sx, sz)) road.cells.set(x, z, 1);
    for (const [x, z] of band) {
      road.cells.set(x, z, 1);
      roadBand.set(x, z, 1);
    }
    road.cells.v.forEach((v, i) => { if (v) keep.v[i] = 1; });
    for (const [x, z] of lineCells(road.pts, cfg.roadWidth + 8, sx, sz)) hedgeBand.set(x, z, 1);  // two blocks each side (no gaps)
    for (const [x, z] of lineCells(road.pts, cfg.roadWidth + 8 + 2 * cfg.scenery, sx, sz)) sceneryBand.set(x, z, 1);
  }
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      if (keep.get(x, z)) continue;
      street.set(x, z, 0);
      if (hedgeBand.get(x, z)) {
        surface.set(x, z, SURF_GRASS);
        wall.set(x, z, WALL_HEDGE);
        top.set(x, z, Math.min(H - 1, ground.get(x, z) + 3));  // 3 high: cars can't climb or hop it
      } else {
        surface.set(x, z, SURF_OUTSIDE);
        if (sceneryBand.get(x, z)) keep.set(x, z, 2);
      }
    }
  }

  // --- buildings ---
  const levelsOf = (t, area) => {
    const levels = parseFloat(t['building:levels']);
    if (Number.isFinite(levels)) return clamp(Math.trunc(levels), 1, 17);
    const height = parseFloat(t.height);
    if (Number.isFinite(height)) return clamp(roundEven(height / 3), 1, 17);
    const b = t.building;
    if (b === 'apartments') return area > 500 ? 9 : 5;
    if (['garages', 'garage', 'roof', 'kiosk', 'shed', 'outbuilding'].includes(b)) return 1;
    if (['house', 'detached'].includes(b)) return 2;
    if (['school', 'kindergarten', 'hospital'].includes(b)) return 3;
    return area > 900 ? 5 : area > 150 ? 2 : 1;
  };
  const wallOf = (t, levels) => {
    const b = t.building;
    if (['garages', 'garage', 'roof', 'industrial', 'retail', 'service', 'kiosk', 'shed'].includes(b)) return WALL_STEEL;
    if (b === 'kindergarten' || t.amenity === 'kindergarten') return WALL_PLASTER;
    if (['school', 'house', 'detached', 'hospital'].includes(b) || t.amenity === 'school') return WALL_TUFF;
    return levels >= 5 ? WALL_PANEL : WALL_TUFF;
  };
  const buildingShapes = new Map();  // OSM id → cells
  for (const ele of osm) {
    const t = tagsOf(ele);
    if (!('building' in t)) continue;
    const polys = ele.type === 'way' ? [wayPoints(ele)] : ele.type === 'relation'
      ? (ele.members || []).filter(m => m.role === 'outer').map(m => (m.geometry || []).filter(Boolean).map(proj)) : [];
    for (const pts of polys) {
      if (pts.length < 3) continue;
      // Nothing stands on a widened road or the hedge.
      const cells = polygonCells(pts, sx, sz).filter(([x, z]) =>
        keep.get(x, z) && wall.get(x, z) !== WALL_HEDGE && !roadBand.get(x, z));
      if (!cells.length) continue;
      const levels = levelsOf(t, cells.length * M_PER_BLOCK * M_PER_BLOCK);
      const base = Math.min(...cells.map(([x, z]) => ground.get(x, z)));
      for (const [x, z] of cells) {
        ground.set(x, z, base);
        wall.set(x, z, wallOf(t, levels));
        top.set(x, z, Math.min(H - 1, base + levels));
      }
      buildingShapes.set(ele.id, cells);
    }
  }

  // --- chargers at parking lots and fuel stations, boost pads on the big streets ---
  for (const ele of osm) {
    const t = tagsOf(ele);
    if (t.amenity !== 'parking' && t.amenity !== 'fuel') continue;
    const pts = ele.type === 'way' ? wayPoints(ele) : ele.type === 'node' ? [proj(ele)] : [];
    if (!pts.length) continue;
    const [cx, cz] = centre(pts).map(Math.trunc);
    for (let z = cz - 2; z < cz + 2; z++) {
      for (let x = cx - 1; x < cx + 2; x++) {
        if (surface.inside(x, z) && !wall.get(x, z) &&
            [SURF_PARKING, SURF_ROAD, SURF_SIDEWALK, SURF_GRASS].includes(surface.get(x, z))) surface.set(x, z, SURF_CHARGER);
      }
    }
  }
  for (const { width, pts } of namedLines) {
    if (width < 4) continue;
    let travelled = 0;
    for (let k = 0; k + 1 < pts.length; k++) {
      const [x0, z0] = pts[k], [x1, z1] = pts[k + 1];
      const seg = dist(x1 - x0, z1 - z0);
      for (let i = 0; i < Math.trunc(seg); i++) {
        if (++travelled % 70 !== 35) continue;  // a pad across the street every 70 blocks
        const px = x0 + (x1 - x0) * i / seg, pz = z0 + (z1 - z0) * i / seg;
        if (keep.inside(px, pz) && keep.get(Math.trunc(px), Math.trunc(pz)) !== 1) continue;  // the other lane, behind the hedge
        if (sharpCorners.some(c => dist(px - c[0], pz - c[1]) < 20)) continue;  // never right before a sharp corner
        for (const [x, z] of lineCells([[px, pz], [px + (x1 - x0) / seg * 0.5, pz + (z1 - z0) / seg * 0.5]], width, sx, sz)) {
          if (surface.get(x, z) === SURF_ROAD && !wall.get(x, z)) surface.set(x, z, SURF_BOOST);
        }
      }
    }
  }

  // --- trees: OSM trees + courtyard trees on open grass ---
  let trees = osm.filter(ele => ele.type === 'node' && tagsOf(ele).natural === 'tree').map(ele => proj(ele).map(Math.trunc));
  const isGrass = v => v === SURF_GRASS || v === SURF_OUTSIDE;
  for (let z = 3; z < sz - 3; z++) {
    for (let x = 3; x < sx - 3; x++) {
      if (!isGrass(surface.get(x, z)) || wall.get(x, z) || hash01(x, z - extra, 7) > 0.022) continue;
      if (near(wall, x, z, 2, v => v) || near(surface, x, z, 1, v => !isGrass(v))) continue;
      trees.push([x, z]);
    }
  }

  // No tree blocks a road (OSM has trees on medians that the widened roads cover; a canopy reaches 2 blocks).
  const canopyBand = new Grid(sx, sz);
  for (const { pts } of roads) for (const [x, z] of lineCells(pts, cfg.roadWidth + 4, sx, sz)) canopyBand.set(x, z, 1);
  trees = trees.filter(([x, z]) => !canopyBand.inside(x, z) ||
    (![SURF_ROAD, SURF_BOOST].includes(surface.get(x, z)) && !canopyBand.get(x, z)));

  // --- places to show in the HUD ---
  let pois = [];
  for (const ele of osm) {
    const t = tagsOf(ele);
    const match = POI_ICONS.find(([k, v]) => t[k] === v);
    if (!match) continue;
    const icon = match[2];
    let pts = ele.type === 'node' ? [proj(ele)] : wayPoints(ele);
    if (!pts.length) pts = (ele.members || []).flatMap(m => (m.geometry || []).filter(Boolean).map(proj));
    if (!pts.length) continue;
    const [x, z] = centre(pts);
    if (!keep.inside(x, z) || !keep.get(Math.trunc(x), Math.trunc(z))) continue;
    let [hy, en] = nameOf(t);
    if (!hy && !en) {
      if (!POI_DEFAULT_NAMES[icon]) continue;
      [hy, en] = POI_DEFAULT_NAMES[icon];
    }
    pois.push([icon, hy, en, decimals(x, 1), decimals(z, 1)]);
  }

  // --- start: in front of the chosen building, facing it; cars on the nearest named street ---
  const st = cfg.start;
  let cells = null, target = null;
  if (st.node) {  // a map point (e.g. a post office): the building it is in, if any
    target = proj(osm.find(ele => ele.type === 'node' && ele.id === st.node));
    cells = [...buildingShapes.values()].find(list => list.some(([x, z]) =>
      Math.abs(x + 0.5 - target[0]) <= 1.5 && Math.abs(z + 0.5 - target[1]) <= 1.5)) || null;
  } else {  // a building address
    const home = osm.find(ele => tagsOf(ele)['addr:street'] === st.street &&
      tagsOf(ele)['addr:housenumber'] === st.number && buildingShapes.has(ele.id));
    cells = buildingShapes.get(home.id);
  }
  let from = cells ? centre(cells).map(v => v + 0.5) : target;
  if (!target) target = from;
  const [tx, tz] = target;
  /** The closest column (its centre) within r of the target that passes the test. */
  const closest = (r, test) => {
    let best = null, bestDist = Infinity;
    for (let z = Math.trunc(tz) - r; z <= Math.trunc(tz) + r; z++) {
      for (let x = Math.trunc(tx) - r; x <= Math.trunc(tx) + r; x++) {
        const d = dist(x + 0.5 - tx, z + 0.5 - tz);
        if (d < bestDist && surface.inside(x, z) && test(x, z)) {
          best = [x + 0.5, z + 0.5];
          bestDist = d;
        }
      }
    }
    return best;
  };
  // On foot, never in the middle of a road, with no building right next to it (the player is 0.6 wide).
  const roomy = (x, z) => !near(wall, x, z, 1, v => v);
  const openGround = (x, z) => surface.inside(x, z) &&
    [SURF_SIDEWALK, SURF_GRASS, SURF_SAND, SURF_PITCH].includes(surface.get(x, z)) && roomy(x, z);
  let [startX, startZ] = closest(30, openGround);
  if (st.onStreet) {  // the closest column of that street (with room around it) to the target
    const sid = streetIndex.get(st.street) + 1;
    const spot = closest(40, (x, z) => street.get(x, z) === sid && roomy(x, z));
    if (spot) {
      [startX, startZ] = spot;
      from = spot;  // (no stepping back)
    }
  }
  // Step back from the building / spot (up to 5 blocks, staying on foot ground) so it fills the view.
  const away = dist(startX - from[0], startZ - from[1]);
  if (away) {
    const ax = (startX - from[0]) / away, az = (startZ - from[1]) / away;
    for (let step = 0; step < 5 && openGround(Math.trunc(startX + ax), Math.trunc(startZ + az)); step++) {
      startX += ax;
      startZ += az;
    }
  }
  trees = trees.filter(t => dist(t[0] + 0.5 - startX, t[1] + 0.5 - startZ) > 3);  // no tree on the start
  const startYaw = decimals(Math.atan2(-(tx - startX), -(tz - startZ)), 3);  // facing the target

  // Park the cars a little way along the street (whichever direction has road), not on top of the start.
  let park = null;
  for (const { name, pts } of namedLines) {
    if (name !== st.street) continue;
    for (let k = 0; k + 1 < pts.length; k++) {
      const [x0, z0] = pts[k], [x1, z1] = pts[k + 1];
      const seg = dist(x1 - x0, z1 - z0) || 1;
      const u = clamp(((startX - x0) * (x1 - x0) + (startZ - z0) * (z1 - z0)) / seg / seg, 0, 1);
      const x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * u;
      const d = dist(x - startX, z - startZ);
      if (!park || d < park.d) park = { d, x, z, dx: (x1 - x0) / seg, dz: (z1 - z0) / seg };
    }
  }
  const roadAt = k => {
    const x = Math.trunc(park.x + park.dx * k), z = Math.trunc(park.z + park.dz * k);
    return surface.inside(x, z) && surface.get(x, z) === SURF_ROAD && !wall.get(x, z);
  };
  const sign = [8, 15, 22].every(roadAt) ? 1 : -1;
  const offsets = [8, 15, 22].map(k => sign * k);
  const carYaw = decimals(Math.atan2(-park.dx * sign, -park.dz * sign), 3);
  // No boost pads right where the cars are parked or where the player starts.
  const midX = park.x + park.dx * offsets[1], midZ = park.z + park.dz * offsets[1];
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      if (surface.get(x, z) === SURF_BOOST && (dist(x - midX, z - midZ) < 22 || dist(x - startX, z - startZ) < 12)) {
        surface.set(x, z, SURF_ROAD);
      }
    }
  }

  // --- crop to the loops (plus a little scenery), sizes in whole chunks ---
  let minX = sx, maxX = 0, minZ = sz, maxZ = 0;
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      if (keep.get(x, z) !== 1) continue;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
  }
  const ox = Math.max(0, minX - cfg.margin), oz = Math.max(0, minZ - cfg.margin);
  const cropSize = (max, origin, size) => {
    const want = Math.min(size - origin, Math.floor((max + cfg.margin - origin + 16) / 16) * 16);
    return want - want % 16;
  };
  const csx = cropSize(maxX, ox, sx), csz = cropSize(maxZ, oz, sz);
  if (ox + csx <= maxX + 4 || oz + csz <= maxZ + 4) throw new Error('the map area is too small for the rings');
  const ringsOut = rings.map(road => {
    const inside = [];
    road.cells.v.forEach((v, i) => { if (v && !wall.v[i]) inside.push([i % sx, Math.floor(i / sx)]); });
    const [cx, cz] = centre(inside).map(v => v + 0.5);
    if (!road.cells.get(Math.trunc(cx), Math.trunc(cz))) throw new Error('ring centre is outside the ring: pick a centre by hand');
    // Only this loop's own streets (at a junction a column may belong to another street).
    const names = new Set(road.ring.ways.map(id => ways.get(id).tags.name));
    const ids = [...names].filter(name => streetIndex.has(name)).map(name => streetIndex.get(name) + 1).sort((a, b) => a - b);
    return { id: road.ring.id, name: road.ring.name, cx: decimals(cx - ox, 1), cz: decimals(cz - oz, 1), streets: ids };
  });
  const crop = grid => {
    const out = new Grid(csx, csz);
    for (let z = 0; z < csz; z++) out.v.set(grid.v.subarray((z + oz) * sx + ox, (z + oz) * sx + ox + csx), z * csx);
    return out;
  };
  [ground, surface, wall, top, street, ringId] = [ground, surface, wall, top, street, ringId].map(crop);
  sx = csx;
  sz = csz;

  const layers = {};
  for (const [key, grid] of Object.entries({ ground, surface, wall, top, street, ring: ringId })) layers[key] = rleBase64(grid.v);
  return {
    data: {
      id: mapId, name: cfg.name,
      attribution: 'Map data © OpenStreetMap contributors (ODbL) · Elevation: SRTM (NASA)',
      sizeX: sx, sizeZ: sz, height: H, metersPerBlock: M_PER_BLOCK,
      // Where column (0, 0) lies on the fixed block grid: saves are moved by the difference when the map grows.
      origin: [ox, oz - extra],
      start: { x: decimals(startX - ox, 2), z: decimals(startZ - oz, 2), yaw: startYaw },
      cars: offsets.map(k => [decimals(park.x + park.dx * k - ox, 2), decimals(park.z + park.dz * k - oz, 2), carYaw]),
      streets,
      pois: pois.map(([icon, hy, en, x, z]) => [icon, hy, en, decimals(x - ox, 1), decimals(z - oz, 1)])
        .filter(p => p[3] >= 0 && p[4] >= 0 && p[3] < sx && p[4] < sz),
      trees: trees.map(([x, z]) => [x - ox, z - oz]).filter(([x, z]) => ground.inside(x, z)),
      rings: ringsOut,
      layers,
    },
    grids: { ground, surface, wall, top, street, ring: ringId },
    // For tests: the smoothed road heights and lines, in cropped coordinates.
    roads: roads.map(r => ({ id: r.ring && r.ring.id, heights: r.heights, samples: r.samples.map(([x, z]) => [x - ox, z - oz]) })),
    buildings: buildingShapes.size,
  };
}

// ---------------------------------------------------------------------------
// Preview picture (a minimal PNG writer)
// ---------------------------------------------------------------------------
function previewPng({ data, grids }, scale = 3) {
  const { ground, surface, wall, top } = grids;
  const COLORS = [[95, 170, 70], [60, 60, 66], [150, 150, 155], [230, 210, 150], [140, 100, 70], [80, 80, 90],
    [70, 190, 90], [40, 255, 120], [255, 160, 20], [130, 130, 136], [70, 120, 60]];           // by SURF_*
  const WALLS = [null, [225, 225, 230], [215, 140, 110], [250, 215, 90], [160, 170, 185], [30, 90, 30]];  // by WALL_*
  const { sx, sz } = ground;
  const pixel = [];
  for (let i = 0; i < sx * sz; i++) {
    const k = wall.v[i] ? 0.6 + 0.4 * (top.v[i] - ground.v[i]) / 17 : 0.7 + 0.3 * ground.v[i] / 28;
    pixel.push((wall.v[i] ? WALLS[wall.v[i]] : COLORS[surface.v[i]]).map(c => clamp(Math.trunc(c * k), 0, 255)));
  }
  for (const [x, z] of data.trees) pixel[z * sx + x] = [20, 100, 30];
  pixel[Math.trunc(data.start.z) * sx + Math.trunc(data.start.x)] = [255, 0, 255];

  const width = sx * scale, height = sz * scale;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      raw.set(pixel[Math.floor(y / scale) * sx + Math.floor(x / scale)], y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (type, body) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);  // 8-bit RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------------
async function main(args) {
  const mapId = args[0] && !args[0].startsWith('--') ? args[0] : 'nornork';
  const cfg = MAPS[mapId];
  if (!cfg) throw new Error(`unknown map "${mapId}" (known: ${Object.keys(MAPS).join(', ')})`);
  const dir = path.join(__dirname, mapId);
  if (args.includes('--download')) await download(cfg, dir);
  const load = file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const result = buildMap(mapId, cfg, load('osm.json').elements, load('elevation.json'));
  const { data } = result;
  const js = `'use strict';
/* ${cfg.name}: generated by tools/maps/build_map.js from OpenStreetMap and SRTM data. Do not edit by hand.
 * Map data © OpenStreetMap contributors, available under the Open Database License (ODbL). */
const MAP_${mapId.toUpperCase()} = ${JSON.stringify(data)};
`;
  const out = path.join(__dirname, '..', '..', 'js', 'maps', mapId + '.js');
  fs.writeFileSync(out, js);
  console.log(`${out}: ${js.length >> 10} KB, ${data.sizeX}×${data.sizeZ} blocks, ${result.buildings} buildings, ` +
    `${data.streets.length} streets, ${data.pois.length} places, ${data.trees.length} trees, start ${JSON.stringify(data.start)}`);
  const p = args.indexOf('--preview');
  if (p >= 0) {
    fs.writeFileSync(args[p + 1], previewPng(result));
    console.log('preview', args[p + 1]);
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(ex => { console.error(ex.message); process.exit(1); });

module.exports = { MAPS, buildMap, previewPng };
