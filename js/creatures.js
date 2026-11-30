'use strict';
/*
 * Animals of Nor Nork: dogs that bark and chase cats, and cats that run away from dogs.
 * Nothing ever gets hurt: cats are faster than dogs, and a car that drives into an animal just
 * makes it bounce up with a "boing" and a spin. To add an animal, add an entry to CREATURE_TYPES.
 *
 *   name, icon   shown in prompts and toasts
 *   size         collision box { halfWidth, height }
 *   speed        walking speed (blocks/s)
 *   hops         moves in little hops instead of walking
 *   sound        its noise: a list of [wave, startHz, endHz, seconds, delay]
 *   chases       the type index it runs after (dogs → cats)
 *   fears        the type index it runs away from (cats → dogs)
 *   barks        makes its sound at people who come close
 *   parts        boxes like car parts (js/cars.js): x = right, y = up from the feet, front toward −z
 *
 * Wild animals wander near where they were born (CREATURE_LEASH), except while chasing or
 * fleeing. Pets are in js/pets.js. Animals use their own seeded random numbers
 * (creatureRandom), never Math.random(), so the game's random sequence stays replayable.
 */

const CREATURES_PER_MAP = 42;   // half dogs, half cats, on open grass (courtyards, parks)
const CREATURE_LEASH = 9;       // wild animals stay this close to home
const CHASE_RADIUS = 7;         // a dog notices a cat this close…
const FEAR_RADIUS = 6;          // …and a cat runs from a dog this close
const BARK_RADIUS = 5;          // dogs bark at people this close

const C_DARK = [0.1, 0.1, 0.12];
const C_PINK = [1, 0.55, 0.65];
const C_WHITE = [0.96, 0.96, 0.98];

/** Two eyes on a face at depth z (front of the head), centred at height y. */
const eyes = (y, z, spread, color = C_DARK, s = 0.035) => [
  solid(color, -spread - s, y - s, z - 0.02, -spread + s, y + s, z),
  solid(color, spread - s, y - s, z - 0.02, spread + s, y + s, z),
];
/** Four legs under a body: x at ±x, z at ±z, from the ground up to `top`. */
const legs = (x, z, top, w, color) => [-1, 1].flatMap(sx => [-1, 1].map(sz =>
  solid(color, sx * x - w, 0, sz * z - w, sx * x + w, top, sz * z + w)));

const DOG = 0, CAT = 1;
const CREATURE_TYPES = [
  {
    name: 'Dog', icon: '🐶', size: { halfWidth: 0.3, height: 0.8 }, speed: 2.6, hops: false,
    sound: [['square', 420, 260, 0.1, 0], ['square', 420, 260, 0.1, 0.16]],  // woof woof
    chases: CAT, barks: true,
    parts: [
      solid([0.72, 0.48, 0.26], -0.2, 0.25, -0.35, 0.2, 0.55, 0.35),   // body
      solid([0.72, 0.48, 0.26], -0.18, 0.4, -0.66, 0.18, 0.75, -0.32), // head
      solid([0.88, 0.72, 0.52], -0.09, 0.42, -0.76, 0.09, 0.56, -0.62),// snout
      solid(C_DARK, -0.04, 0.52, -0.78, 0.04, 0.57, -0.75),            // nose
      ...eyes(0.64, -0.66, 0.08),
      solid([0.45, 0.28, 0.14], -0.26, 0.48, -0.58, -0.17, 0.74, -0.42), // floppy ears
      solid([0.45, 0.28, 0.14], 0.17, 0.48, -0.58, 0.26, 0.74, -0.42),
      solid([0.72, 0.48, 0.26], -0.04, 0.5, 0.33, 0.04, 0.78, 0.41),   // tail
      solid([0.9, 0.15, 0.15], -0.19, 0.4, -0.37, 0.19, 0.46, -0.31),  // red collar
      ...legs(0.13, 0.25, 0.28, 0.06, [0.6, 0.38, 0.2]),
    ],
  },
  {
    name: 'Cat', icon: '🐱', size: { halfWidth: 0.25, height: 0.6 }, speed: 2.4, hops: false,
    sound: [['sine', 700, 500, 0.12, 0], ['sine', 900, 600, 0.22, 0.12]],    // mee-ow
    fears: DOG,
    parts: [
      solid([0.95, 0.6, 0.25], -0.15, 0.2, -0.3, 0.15, 0.42, 0.28),   // ginger body
      solid([0.95, 0.6, 0.25], -0.15, 0.32, -0.52, 0.15, 0.58, -0.26), // head
      solid([0.95, 0.6, 0.25], -0.14, 0.58, -0.44, -0.06, 0.68, -0.36), // ears
      solid([0.95, 0.6, 0.25], 0.06, 0.58, -0.44, 0.14, 0.68, -0.36),
      solid(C_WHITE, -0.07, 0.33, -0.54, 0.07, 0.42, -0.5),            // white muzzle
      solid(C_PINK, -0.02, 0.41, -0.55, 0.02, 0.44, -0.53),            // nose
      ...eyes(0.48, -0.52, 0.07, [0.3, 0.8, 0.3], 0.03),               // green eyes
      solid([0.8, 0.45, 0.15], -0.12, 0.3, -0.2, 0.12, 0.43, -0.12),   // stripes
      solid([0.8, 0.45, 0.15], -0.12, 0.3, 0.05, 0.12, 0.43, 0.13),
      solid([0.95, 0.6, 0.25], -0.03, 0.38, 0.28, 0.03, 0.8, 0.34),    // tail up
      ...legs(0.1, 0.2, 0.22, 0.04, [0.95, 0.6, 0.25]),
    ],
  },
];

const creatures = [];
let creatureRandom = mulberry32(1);

function makeCreature(type, x, y, z) {
  return {
    type, x, y, z,
    yaw: creatureRandom() * Math.PI * 2,
    vx: 0, vy: 0, vz: 0, onGround: false, stepOffset: 0,
    homeX: x, homeZ: z,         // wild animals wander around here
    timer: creatureRandom() * 2,// until the next "what shall I do?" decision
    walking: false, walkYaw: 0,
    phase: 0,                   // walk cycle, for the little bob
    spin: 0,                    // seconds of spinning after a car bump
    bumpCooldown: 0,
    soundCooldown: 0,           // seconds until it may bark / meow again
    chasing: false, fleeing: false,
    happy: 0,                   // seconds of floating hearts
    isPet: false,
    riding: null,               // the car a pet sits on
  };
}

/** Fills the world with animals on open grass (called on 'worldStarted'). Same seed → same animals. */
function spawnCreatures() {
  creatures.length = 0;
  creatureRandom = mulberry32((game.seed ^ 0x5eed) >>> 0);
  for (let tries = 0; creatures.length < CREATURES_PER_MAP && tries < 1200; tries++) {
    const x = 4 + creatureRandom() * (WORLD_X - 8);
    const z = 4 + creatureRandom() * (WORLD_Z - 8);
    if (!isMapGrass(x, z)) continue;
    const y = surfaceY(x, z);
    creatures.push(makeCreature(creatures.length % CREATURE_TYPES.length, x, y, z));
  }
}

function playCreatureSound(creature) {
  for (const [wave, f0, f1, seconds, delay] of CREATURE_TYPES[creature.type].sound) playTone(wave, f0, f1, seconds, 0.07, delay);
}

/** The closest wild-or-pet animal of `type` within `radius` (not one riding a car), or null. */
function nearestCreature(c, type, radius) {
  let best = null, bestDist = radius;
  for (const other of creatures) {
    if (other === c || other.type !== type || other.riding) continue;
    const d = Math.hypot(other.x - c.x, other.z - c.z);
    if (d < bestDist) {
      best = other;
      bestDist = d;
    }
  }
  return best;
}

/** Barks / meows, but not too often, and only when the player is near enough to hear it. */
function makeNoise(c, hearing) {
  if (c.soundCooldown > 0 || Math.hypot(c.x - player.x, c.z - player.z) > hearing) return;
  playCreatureSound(c);
  c.soundCooldown = 2.5 + creatureRandom() * 3;
}

/**
 * Where a wild animal wants to go: cats run from dogs, dogs chase cats (a little slower, so
 * they never catch one) and bark at people; otherwise wander, rest, and come back home.
 */
function wildSteering(c, dt) {
  const T = CREATURE_TYPES[c.type];
  if (T.fears !== undefined) {
    const dog = nearestCreature(c, T.fears, FEAR_RADIUS);
    c.fleeing = !!dog;
    if (dog) {
      const dx = c.x - dog.x, dz = c.z - dog.z, d = Math.hypot(dx, dz) || 1;
      if (c.soundCooldown <= 0) makeNoise(c, 14);
      c.homeX = c.x;  // a scared cat makes a new home where it ends up
      c.homeZ = c.z;
      // Cornered (against a wall)? Dart sideways along it instead.
      c.stuck = Math.hypot(c.vx, c.vz) < 1 ? (c.stuck || 0) + dt : 0;
      if (c.stuck > 0.3) {
        if (c.onGround) c.vy = 8;  // hop up onto a ledge…
        const side = c.phase % 2 < 1 ? 1 : -1;  // …or dart sideways along the wall
        return { x: -dz / d * side, z: dx / d * side, speed: 5.5 };
      }
      return { x: dx / d, z: dz / d, speed: 5.5 };
    }
  }
  if (T.chases !== undefined) {
    const cat = nearestCreature(c, T.chases, CHASE_RADIUS);
    if (cat) {
      const dx = cat.x - c.x, dz = cat.z - c.z, d = Math.hypot(dx, dz) || 1;
      if (!c.chasing) makeNoise(c, 18);
      c.chasing = true;
      if (d < 1.8) return null;  // close enough: just bark, never touch
      return { x: dx / d, z: dz / d, speed: 4.2 };
    }
    if (c.chasing) {  // lost it: this is home now
      c.chasing = false;
      c.homeX = c.x;
      c.homeZ = c.z;
    }
  }
  if (T.barks && !player.driving && Math.hypot(c.x - player.x, c.z - player.z) < BARK_RADIUS) makeNoise(c, BARK_RADIUS);

  c.timer -= dt;
  if (c.timer <= 0) {
    c.walking = creatureRandom() < 0.6;
    c.walkYaw = creatureRandom() * Math.PI * 2;
    c.timer = 1.5 + creatureRandom() * 3;
    if (T.barks && creatureRandom() < 0.3) makeNoise(c, 14);
  }
  const hx = c.homeX - c.x, hz = c.homeZ - c.z;
  if (Math.hypot(hx, hz) > CREATURE_LEASH) {
    c.walking = true;
    c.walkYaw = Math.atan2(-hx, -hz);
  }
  if (!c.walking) return null;
  const f = forwardOf(c.walkYaw);
  return { x: f.x, z: f.z, speed: T.speed };
}

/** A car driving into an animal: it bounces up and spins (and is fine). */
function bumpByCars(c, T) {
  if (c.bumpCooldown > 0) return;
  for (const car of cars) {
    if (Math.abs(car.speed) < 3) continue;
    const dx = c.x - car.x, dz = c.z - car.z, d = Math.hypot(dx, dz) || 1;
    if (d > 1.9 || Math.abs(c.y - car.y) > 1.5) continue;
    c.vy = 9;
    c.vx = dx / d * 6;
    c.vz = dz / d * 6;
    c.spin = 0.9;
    c.bumpCooldown = 1.2;
    playTone('sine', 300, 900, 0.25, 0.08);  // boing!
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      spawnParticle({
        x: c.x, y: c.y + T.size.height * 0.6, z: c.z, vx: Math.cos(a) * 3, vy: 2, vz: Math.sin(a) * 3,
        life: 0.5, color: [1, 1, 0.5], size: 0.07, glow: true, gravity: 0, drag: 2,
      });
    }
    return;
  }
}

function updateCreatures(dt) {
  for (const c of creatures) {
    if (c.riding) continue;  // a pet on a car roof is drawn on the car (js/models.js)
    const T = CREATURE_TYPES[c.type];
    const want = c.isPet ? petSteering(c) : wildSteering(c, dt);

    // Ease toward the wanted velocity (slower to react in the air), face where we go.
    const k = Math.min(1, (c.onGround ? 8 : 1.5) * dt);
    const wx = want ? want.x * want.speed : 0, wz = want ? want.z * want.speed : 0;
    c.vx += (wx - c.vx) * k;
    c.vz += (wz - c.vz) * k;
    if (want && want.speed > 0) {
      const targetYaw = Math.atan2(-want.x, -want.z);
      let turn = targetYaw - c.yaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      c.yaw += turn * Math.min(1, 6 * dt);
      if (T.hops && c.onGround) c.vy = 4.5;  // little hops
    }
    if (c.spin > 0) {
      c.spin -= dt;
      c.yaw += 14 * dt;
    }

    c.vy = Math.max(c.vy - worldTheme.gravity * dt, -30);
    const wasX = c.x, wasZ = c.z;
    moveEntity(c, c.vx * dt, c.vy * dt, c.vz * dt, T.size.halfWidth, T.size.height);
    if (!isPlayArea(c.x, c.z) && isPlayArea(wasX, wasZ)) {  // the ring's hedge is a wall for animals
      c.x = wasX;
      c.z = wasZ;
      c.vx = c.vz = 0;
    }
    c.stepOffset *= Math.exp(-14 * dt);
    c.phase += Math.hypot(c.vx, c.vz) * dt * 4;
    if (c.happy > 0) c.happy -= dt;
    if (c.bumpCooldown > 0) c.bumpCooldown -= dt;
    if (c.soundCooldown > 0) c.soundCooldown -= dt;
    bumpByCars(c, T);

    if (c.y < -5) {  // fell out of the world: back home
      c.x = c.homeX;
      c.z = c.homeZ;
      c.y = surfaceY(c.x, c.z);
      c.vx = c.vy = c.vz = 0;
    }
  }
}

function initCreatures() {
  events.on('worldStarted', spawnCreatures);
  events.on('update', updateCreatures);
}
