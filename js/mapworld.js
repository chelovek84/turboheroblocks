'use strict';
/*
 * The world: builds the blocks from a real map made by tools/maps/build_map.js (js/maps/*.js,
 * from OpenStreetMap + SRTM elevation), and tells the HUD (and missions) which street / place
 * is nearby.
 *
 * A map has per-column layers (see the tool's docstring): ground height, surface kind, building
 * wall kind and top height, and a street-name id. Buildings are solid boxes, one block per floor,
 * with a window on every block. Cars, chargers and boost pads are placed by the tool.
 *
 * Map data © OpenStreetMap contributors (ODbL); the credit is shown in the world chooser.
 */

// Surface kinds (SURF_* in the tool) → blocks.
const MAP_SURFACE_BLOCKS = [
  BLOCK.GRASS, BLOCK.ROAD, BLOCK.STONE, BLOCK.SAND, BLOCK.DIRT,
  BLOCK.ROAD, BLOCK.GRASS, BLOCK.CHARGER, BLOCK.BOOST, BLOCK.STONE,
  BLOCK.GRASS,  // SURF_OUTSIDE: scenery grass beyond the ring's hedge
];
const SURF_OUTSIDE = 10;
// Building wall kinds (WALL_* in the tool) → blocks (0 = no building).
const MAP_WALL_BLOCKS = [0, BLOCK.PANEL_WALL, BLOCK.TUFF_WALL, BLOCK.PLASTER_WALL, BLOCK.STEEL, BLOCK.LEAVES];
const WALL_HEDGE = 5;  // the 2-block hedge just outside the ring road: the world's border

const PLACE_RADIUS = 9;    // a place counts as "here" within this many blocks
const STREET_RADIUS = 3;   // and the street within this many

/** Decoded layers of the current world (null until a world is built). */
let mapLayers = null;

/** Base64 run-length data → Uint8Array of `length` bytes. */
function decodeMapLayer(b64, length) {
  const bin = atob(b64);
  const out = new Uint8Array(length);
  let i = 0, o = 0;
  while (i < bin.length && o < length) {
    const value = bin.charCodeAt(i++);
    let run = 0, shift = 0, b;
    do {
      b = bin.charCodeAt(i++);
      run |= (b & 0x7f) << shift;
      shift += 7;
    } while (b & 0x80);
    out.fill(value, o, Math.min(length, o + run));
    o += run;
  }
  return out;
}

/** Builds the current world (worldTheme.map). The same map and seed always give the same world. */
function generateWorld(seed) {
  const map = worldTheme.map;
  setWorldSize(map.sizeX, map.sizeZ, map.height);
  generateMapWorld(map, seed);
}

/** A tree: a trunk of 4–5 wood blocks under a leafy canopy (the seed varies the details). */
function growTree(x, groundY, z, seed) {
  const trunkHeight = 4 + ((hash2(x, z, seed + 5) * 2) | 0);
  for (let y = groundY + 1; y <= groundY + trunkHeight; y++) setBlockRaw(x, y, z, BLOCK.WOOD);
  const top = groundY + trunkHeight;

  // Canopy: two wide layers (radius 2) under two narrow ones (radius 1).
  // Corners are skipped on the narrow layers and randomly on the wide ones.
  for (let dy = -2; dy <= 1; dy++) {
    const r = dy >= 0 ? 1 : 2;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const isCorner = Math.abs(dx) === r && Math.abs(dz) === r;
        if (isCorner && (dy >= 0 || hash2(x + dx * 7, z + dz * 13 + dy, seed) < 0.5)) continue;
        if (getBlock(x + dx, top + dy, z + dz) === BLOCK.AIR) setBlockRaw(x + dx, top + dy, z + dz, BLOCK.LEAVES);
      }
    }
  }
}

/** Fills `world` from a map (WORLD_X/Z/HEIGHT were already set to the map's size). */
function generateMapWorld(map, seed) {
  const n = map.sizeX * map.sizeZ;
  const L = {};
  for (const key in map.layers) L[key] = decodeMapLayer(map.layers[key], n);
  mapLayers = L;
  world.fill(BLOCK.AIR);

  for (let z = 0; z < map.sizeZ; z++) {
    for (let x = 0; x < map.sizeX; x++) {
      const i = z * map.sizeX + x;
      const g = L.ground[i];
      for (let y = 0; y < g - 3; y++) world[blockIndex(x, y, z)] = BLOCK.STONE;
      for (let y = Math.max(0, g - 3); y < g; y++) world[blockIndex(x, y, z)] = BLOCK.DIRT;
      world[blockIndex(x, g, z)] = MAP_SURFACE_BLOCKS[L.surface[i]] || BLOCK.GRASS;
      const wall = MAP_WALL_BLOCKS[L.wall[i]];
      if (wall) {
        if (L.wall[i] !== WALL_HEDGE) world[blockIndex(x, g, z)] = BLOCK.STONE;  // foundation (a hedge grows on grass)
        for (let y = g + 1; y <= L.top[i] && y < WORLD_HEIGHT; y++) world[blockIndex(x, y, z)] = wall;
      }
    }
  }
  for (const [x, z] of map.trees) {
    const i = z * map.sizeX + x;
    if (x > 2 && z > 2 && x < map.sizeX - 3 && z < map.sizeZ - 3 && !L.wall[i]) growTree(x, L.ground[i], z, seed);
  }
}

/** Start position {x, y, z, yaw} for the current world (where R / 🏠 sends you). */
function homePoint() {
  const map = worldTheme.map;
  return { x: map.start.x, y: surfaceY(map.start.x, map.start.z), z: map.start.z, yaw: map.start.yaw };
}

/** What is near the player right now (updated a few times a second by updatePlace). */
const place = { street: 0, poi: null, frame: 0 };

/** Finds the street under/near the player and the closest named place; tells missions when they change. */
function updatePlace() {
  const map = worldTheme.map;
  if (!mapLayers || ++place.frame % 6) return;
  const px = Math.floor(player.x), pz = Math.floor(player.z);
  let street = 0;
  for (let r = 0; r <= STREET_RADIUS && !street; r++) {
    for (let dz = -r; dz <= r && !street; dz++) {
      for (let dx = -r; dx <= r && !street; dx++) {
        const x = px + dx, z = pz + dz;
        if (x >= 0 && z >= 0 && x < map.sizeX && z < map.sizeZ) street = mapLayers.street[z * map.sizeX + x];
      }
    }
  }
  let best = null, bestDist = PLACE_RADIUS;
  for (const poi of map.pois) {
    const d = Math.hypot(poi[3] - player.x, poi[4] - player.z);
    if (d < bestDist) {
      best = poi;
      bestDist = d;
    }
  }
  if (street && street !== place.street) {
    const [hy, en] = map.streets[street - 1];
    events.emit('streetVisited', { hy, en, driving: !!player.driving });
  }
  if (best && best !== place.poi) events.emit('placeVisited', { icon: best[0], hy: best[1], en: best[2] });
  place.street = street;
  place.poi = best;
}

/** The HUD line: 📍 street and the closest named place ('' when there is neither). */
function placeText() {
  const map = worldTheme.map;
  if (!mapLayers) return '';
  const parts = [];
  if (place.street) parts.push('📍 ' + localName(map.streets[place.street - 1][0], map.streets[place.street - 1][1]));
  if (place.poi) parts.push(place.poi[0] + ' ' + localName(place.poi[1], place.poi[2]));
  return parts.join('   ');
}

function initMapWorld() {
  events.on('update', updatePlace);
  events.on('worldStarted', () => { place.street = 0; place.poi = null; });
}

/** A real name in the current language (OSM doesn't have every name in both). */
function localName(hy, en) {
  return language === 'hy' ? hy || en : en || hy;
}

/** True if a column's top block is open grass (for placing animals). */
function isMapGrass(x, z) {
  if (!mapLayers) return false;
  const i = Math.floor(z) * worldTheme.map.sizeX + Math.floor(x);
  return !mapLayers.wall[i] && mapLayers.surface[i] !== SURF_OUTSIDE && MAP_SURFACE_BLOCKS[mapLayers.surface[i]] === BLOCK.GRASS;
}

/** True inside the rings and on the street joining them (the reachable world), false on the hedge and the scenery beyond it. */
function isPlayArea(x, z) {
  if (!mapLayers) return true;
  x = Math.floor(x);
  z = Math.floor(z);
  if (x < 0 || z < 0 || x >= worldTheme.map.sizeX || z >= worldTheme.map.sizeZ) return false;
  const i = z * worldTheme.map.sizeX + x;
  return mapLayers.surface[i] !== SURF_OUTSIDE && mapLayers.wall[i] !== WALL_HEDGE;
}
