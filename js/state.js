'use strict';
/*
 * Mutable game state: the player, cars and other entities, the camera, and which
 * inputs are held. Entity constructors live here too.
 */

const player = {
  x: 0, y: 0, z: 0,        // feet position
  vx: 0, vy: 0, vz: 0,
  yaw: 0, pitch: 0,        // yaw 0 looks toward −z
  onGround: false,
  groundGrace: 0,          // >0 shortly after touching ground: allows stepping up a block
  stepOffset: 0,           // visual-only: smooths the camera after an auto-step
  flying: false,
  hero: false,
  boostTimer: 0,           // >0 while flung by a boost pad or explosion (little air control)
  boostCooldown: 0,
  driving: null,           // the car being driven, or null
};

const cars = [];
const orbs = [];           // Hero Power Orbs: { x, y, z, active, respawnTimer, phase }
const particles = [];
const beams = [];          // hero blasts: { x0, y0, z0, x1, y1, z1, life, maxLife }
const clouds = [];
const litTNT = new Map();  // block index → { x, y, z, fuse } (seconds left)

const game = {
  time: 0,                 // seconds of play
  paused: true,
  started: false,          // PLAY was pressed at least once (the menu then says KEEP PLAYING)
  touchMode: !!(window.matchMedia && matchMedia('(pointer: coarse)').matches),
  remoteMode: false,       // TV remote controls (js/remote.js)
  pointerLocked: false,
  seed: 1,
  selectedSlot: 0,         // hotbar slot 0..8 (block id = slot + 1)
  target: null,            // block under the crosshair (a raycast hit) or null
  shake: 0,                // camera shake strength, decays quickly
  summonCount: 0,
  lastSpaceTap: 0,         // for double-tap-to-fly
  saveTimer: 0,
  dayTime: 0.05,           // 0…1 through day and night (js/daynight.js)
};

const cooldowns = {
  blast: 0,                // hero blast fire rate
  bump: 0,                 // car crash sound
  landingToast: 0,         // "Oof!" / "SUPERHERO LANDING!" message
};

const camera = {
  x: 0, y: 0, z: 0,        // eye position (including shake)
  fx: 0, fy: 0, fz: -1,    // forward unit vector
  fov: BASE_FOV,
  orbit: 0,                // extra yaw of the chase cam, from mouse/drag while driving
  chase: { x: 0, y: 0, z: 0 },  // smoothed chase-cam position
};

// ---------------------------------------------------------------------------
// Held inputs. Keyboard keys by KeyboardEvent.code; the touch D-pad and the TV
// remote's ▲▼ rocker separately.
// ---------------------------------------------------------------------------
const keys = {};
const dpad = { up: false, down: false, left: false, right: false };
const remote = {
  up: false, down: false,  // ▲▼ rocker (PageUp/PageDown or ChannelUp/ChannelDown)
  turnTime: 0,             // how long ⬅️/➡️ has been held (turning speeds up)
  sinceLook: 99,           // seconds since ▲▼ was last used (for auto-levelling)
  buildTimers: {},         // 🔴/🟢 hold-to-repeat timers by key
};

const isForwardHeld = () => keys.KeyW || keys.ArrowUp || dpad.up;
const isBackHeld = () => keys.KeyS || keys.ArrowDown || dpad.down;
const isLeftHeld = () => keys.KeyA || keys.ArrowLeft || dpad.left;
const isRightHeld = () => keys.KeyD || keys.ArrowRight || dpad.right;
const isRunHeld = () => keys.ShiftLeft || keys.ShiftRight;
const isFlyUpHeld = () => keys.Space || remote.up;
const isDownHeld = () => keys.KeyC || keys.ControlLeft || keys.ControlRight || remote.down;

function releaseAllKeys() {
  for (const k in keys) keys[k] = false;
  remote.up = remote.down = false;
  for (const k in remote.buildTimers) clearInterval(remote.buildTimers[k]);
  remote.buildTimers = {};
}

/** Picks the keyboard, touch or TV-remote wording for a message, in the current language (`parts` as in tr()). */
const byInput = (keyboardText, touchText, remoteText = keyboardText, parts = undefined) =>
  tr(game.remoteMode ? remoteText : game.touchMode ? touchText : keyboardText, parts);

// ---------------------------------------------------------------------------
// Entity constructors
// ---------------------------------------------------------------------------
function makeCar(x, y, z, yaw, type, color, battery) {
  const car = {
    x, y, z, yaw,
    type: type | 0,                          // 0 truck, 1 sports EV, 2 roadster
    color: Array.isArray(color) ? color : CAR_TYPES[type | 0].color,
    battery: battery === undefined ? 100 : battery,
    speed: 0,                                // along the heading; negative = reversing
    vy: 0,
    onGround: false,
    groundGrace: 0,
    stepOffset: 0,
    pitch: 0,                                // visual tilt on steps and jumps
    boostCooldown: 0,
    charging: false,
    turboOn: false,
    born: game.time,
  };
  // Lift it out of any blocks it was placed in.
  for (let i = 0; i < 40 && carHitsBlocks(car.x, car.y, car.z, car.yaw); i++) car.y += 1;
  return car;
}

/** The three starter cars, side by side on the track's straight in front of the spawn point. */
function spawnStarterCars() {
  // The three starter cars, parked where the map says (on the street by the start).
  worldTheme.map.cars.forEach(([x, z, yaw], type) => cars.push(makeCar(x, surfaceY(x, z), z, yaw, type, CAR_TYPES[type].color)));
}

/** Moves an orb to a random spot hovering over the terrain and switches it on. */
function placeOrbRandomly(orb) {
  let x, z;
  for (let tries = 0; tries < 30; tries++) {  // somewhere inside the ring (js/mapworld.js isPlayArea)
    x = 8 + Math.random() * (WORLD_X - 16);
    z = 8 + Math.random() * (WORLD_Z - 16);
    if (isPlayArea(x, z)) break;
  }
  orb.x = x;
  orb.z = z;
  orb.y = surfaceY(x, z) + 1.6;
  orb.active = true;
  orb.respawnTimer = 0;
}

/** Fifteen Hero Power Orbs in random spots (some on rooftops: fly up to get them). */
function spawnOrbs() {
  orbs.length = 0;
  for (let i = 0; i < 15; i++) {
    const orb = { phase: i * 1.7 };
    placeOrbRandomly(orb);
    orbs.push(orb);
  }
}

function spawnClouds() {
  clouds.length = 0;
  for (let i = 0; i < worldTheme.clouds; i++) {
    clouds.push({
      x: Math.random() * (WORLD_X + 80) - 40,
      z: Math.random() * (WORLD_Z + 80) - 40,
      width: 6 + Math.random() * 12,
      depth: 5 + Math.random() * 9,
      y: WORLD_HEIGHT + 12 + Math.random() * 7,  // above the tallest buildings
    });
  }
}

/**
 * Adds a particle (a small cube).
 *   life     seconds until it disappears
 *   glow     drawn additively and flies through blocks; otherwise it bounces off them
 *   gravity  downward acceleration (negative floats up)
 *   drag     velocity damping per second
 */
function spawnParticle(p) {
  if (particles.length >= MAX_PARTICLES) return;
  particles.push({
    x: p.x, y: p.y, z: p.z,
    vx: p.vx, vy: p.vy, vz: p.vz,
    life: p.life, maxLife: p.life,
    r: p.color[0], g: p.color[1], b: p.color[2],
    size: p.size,
    glow: p.glow,
    gravity: p.gravity,
    drag: p.drag || 0,
  });
}
