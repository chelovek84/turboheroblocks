'use strict';
/*
 * Game-wide constants: world size, block types, textures and the tuning numbers
 * that decide how the player and the cars move.
 *
 * All game scripts are classic <script> files that share one global scope, so
 * everything declared at the top level here is visible to the files loaded after it.
 */

// ---------------------------------------------------------------------------
// World layout
// ---------------------------------------------------------------------------
const CHUNK_SIZE = 16;                         // a chunk is 16×16 blocks wide and the full world height
// The size of the CURRENT world: each map (js/maps/) brings its own. Changed only by
// setWorldSize() (js/world.js) when a world starts.
let WORLD_X = 160, WORLD_Z = 160, WORLD_HEIGHT = 32;
let CHUNKS_X = WORLD_X / CHUNK_SIZE, CHUNKS_Z = WORLD_Z / CHUNK_SIZE;
// (Gravity is per world: WORLD_THEMES[…].gravity in js/worlds.js.)


// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------
const BLOCK = Object.freeze({
  AIR: 0,
  GRASS: 1,
  ROAD: 2,
  STONE: 3,
  STEEL: 4,
  BRICK: 5,
  GLASS: 6,
  CHARGER: 7,
  BOOST: 8,
  TNT: 9,
  // Terrain only (not in the hotbar):
  DIRT: 10,
  WOOD: 11,
  LEAVES: 12,
  SAND: 13,
  PANEL_WALL: 14,  // map buildings (js/mapworld.js): Soviet concrete panel blocks…
  TUFF_WALL: 15,   // …Armenian tuff stone (schools, houses)…
  PLASTER_WALL: 16,// …and painted plaster (kindergartens). One block per floor, a window on each.
});
const NUM_BLOCKS = 17;
const HOTBAR_SIZE = 9;  // hotbar slot i holds block id i + 1

const BLOCK_NAMES = [
  'Air', 'Grass', 'Asphalt Road', 'Stone', 'Steel Cyber Panel', 'Red Hero Brick',
  'Glass Window', 'EV Supercharger Pad', 'Turbo Boost Pad', 'TNT Mega-Charge',
  'Dirt', 'Wood', 'Leaves', 'Sand',
  'Apartment Wall', 'Tuff Stone Wall', 'Kindergarten Wall',
];

// Tiles in the texture atlas (see textures.js): 20 of 32 used.
const TILE_PX = 16;
const ATLAS_TILES = 32;
const TILE = Object.freeze({
  GRASS_TOP: 0,
  GRASS_SIDE: 1,
  DIRT: 2,
  ROAD: 3,
  STONE: 4,
  STEEL: 5,
  BRICK: 6,
  GLASS: 7,
  CHARGER: 8,
  BOOST: 9,
  TNT_SIDE: 10,
  TNT_TOP: 11,
  WOOD_SIDE: 12,
  LEAVES: 13,
  SAND: 14,
  WOOD_TOP: 15,
  PANEL_SIDE: 16,
  TUFF_SIDE: 17,
  PLASTER_SIDE: 18,
  ROOF: 19,
});

// Which tile each block shows on its top, bottom and sides.
const TEX_TOP = 0, TEX_BOTTOM = 1, TEX_SIDE = 2;
const BLOCK_TEXTURES = [
  null,                                                // AIR
  [TILE.GRASS_TOP, TILE.DIRT, TILE.GRASS_SIDE],        // GRASS
  [TILE.ROAD, TILE.STONE, TILE.STONE],                 // ROAD
  [TILE.STONE, TILE.STONE, TILE.STONE],                // STONE
  [TILE.STEEL, TILE.STEEL, TILE.STEEL],                // STEEL
  [TILE.BRICK, TILE.BRICK, TILE.BRICK],                // BRICK
  [TILE.GLASS, TILE.GLASS, TILE.GLASS],                // GLASS
  [TILE.CHARGER, TILE.STEEL, TILE.STEEL],              // CHARGER
  [TILE.BOOST, TILE.STEEL, TILE.STEEL],                // BOOST
  [TILE.TNT_TOP, TILE.TNT_TOP, TILE.TNT_SIDE],         // TNT
  [TILE.DIRT, TILE.DIRT, TILE.DIRT],                   // DIRT
  [TILE.WOOD_TOP, TILE.WOOD_TOP, TILE.WOOD_SIDE],      // WOOD
  [TILE.LEAVES, TILE.LEAVES, TILE.LEAVES],             // LEAVES
  [TILE.SAND, TILE.SAND, TILE.SAND],                   // SAND
  [TILE.ROOF, TILE.ROOF, TILE.PANEL_SIDE],                        // PANEL_WALL
  [TILE.ROOF, TILE.ROOF, TILE.TUFF_SIDE],                         // TUFF_WALL
  [TILE.ROOF, TILE.ROOF, TILE.PLASTER_SIDE],                      // PLASTER_WALL
];

// "Cutout" blocks have see-through pixels: they don't hide their neighbours' faces
// and don't darken corners (ambient occlusion).
const IS_CUTOUT = new Uint8Array(NUM_BLOCKS);
IS_CUTOUT[BLOCK.GLASS] = 1;
IS_CUTOUT[BLOCK.LEAVES] = 1;

// Glowing blocks ignore shading and are drawn slightly brighter than full light.
const IS_GLOWING = new Uint8Array(NUM_BLOCKS);
IS_GLOWING[BLOCK.CHARGER] = 1;
IS_GLOWING[BLOCK.BOOST] = 1;

// ---------------------------------------------------------------------------
// Look
// ---------------------------------------------------------------------------
// The sky/fog colour and gravity are per world: see js/worlds.js.
const FOG_NEAR = 42;
const FOG_FAR = 118;
const BASE_FOV = 72;                   // degrees; widens a little at high speed
const MAX_PIXEL_RATIO = 1.25;          // keeps the old target GPU (Radeon HD 6670) fast

// ---------------------------------------------------------------------------
// Player tuning
// ---------------------------------------------------------------------------
const PLAYER_SIZE = { halfWidth: 0.3, height: 1.8, eyeHeight: 1.62 };

const PLAYER_MOVE = {
  walkSpeed: 5,       runSpeed: 7.5,
  heroSpeed: 11,      heroRunSpeed: 16,
  flySpeed: 18,       flyRunSpeed: 30,
  jumpSpeed: 8.6,     heroJumpSpeed: 15,
  maxFallSpeed: 55,
  groundAccel: 14,    airAccel: 4,   flyAccel: 6,
  boostedAccel: 0.6,  // almost no steering while flung by a boost pad or explosion
  hardLandingSpeed: 17,
  boostPadSpeed: 22,  boostPadLift: 10,
  reach: 6,           // how far away you can break/build
  doubleTapMs: 320,   // Space twice within this = toggle flying (Hero Mode)
};

// ---------------------------------------------------------------------------
// Car tuning (the HUD shows speed × 6 as km/h)
// ---------------------------------------------------------------------------
const CAR_TUNING = {
  maxSpeed: 17,
  turboSpeed: 30,
  ecoSpeed: 5,            // flat battery: slow, but never stranded
  reverseSpeed: 8,
  boostPadSpeed: 34,
  accel: 15,
  turboAccel: 32,
  brake: 30,
  reverseAccel: 12,
  rollingFriction: 6,
  airFriction: 0.5,
  overspeedDecel: 12,     // how fast you slow down after leaving turbo/boost speed
  drainPerSec: 1.1,       // % battery while the pedal is down
  turboDrainPerSec: 5,
  regenPerSec: 0.6,       // always trickles back in
  chargePerSec: 35,       // standing on an EV Supercharger pad
  minBattery: 0.5,        // below this the car is in eco mode
  maxCars: 12,
  // Collision shape: two boxes, one over each axle.
  halfWidth: 0.85,
  height: 1.3,
  axleOffset: 0.8,
};

// Car types (names, models, speeds) are in js/cars.js. These are the random paint colours for summoned cars.
const CAR_COLORS = [
  [0.76, 0.79, 0.84],  // silver
  [0.1, 0.45, 1.0],    // blue
  [0.92, 0.12, 0.12],  // red
  [0.2, 0.85, 0.3],
  [0.6, 0.25, 0.95],
  [1, 0.75, 0.1],
  [1, 0.42, 0.72],
  [0.1, 0.85, 0.85],
];

const MAX_PARTICLES = 700;
const AUTOSAVE_SECONDS = 5;
const SAVE_KEY = 'turbohero_blocks_save_v1';
