'use strict';
/*
 * Pets. Walk up to an animal and press E / 🐾 / OK to make it your pet (press again to pat it).
 * A pet follows you, rides on the roof of your car, and comes along to every world (if more
 * places are added). One pet at a time: making a new friend sends the old pet back to play.
 * The pet's kind is kept in progress.pet (js/progress.js), so it survives reloads.
 *
 * Emits 'petAdopted' (creature), 'petPatted' (creature), 'petRide' (car).
 */

const BEFRIEND_DISTANCE = 2.6;      // how close you must be to make friends / pat
const PET_FOLLOW_DISTANCE = 2.2;    // the pet stops this close to you
const PET_TELEPORT_DISTANCE = 18;   // further than this (flying, teleporting home…) and it catches up by magic

function currentPet() {
  return creatures.find(c => c.isPet) || null;
}

/** The closest animal within reach (not one riding a car), with its distance, or null. */
function creatureNearby() {
  let best = null, bestDist = BEFRIEND_DISTANCE;
  for (const c of creatures) {
    if (c.riding) continue;
    const d = Math.hypot(c.x - player.x, c.z - player.z);
    if (d < bestDist && Math.abs(c.y - player.y) < 2) {
      best = c;
      bestDist = d;
    }
  }
  return best ? { creature: best, dist: bestDist } : null;
}

/**
 * What E / 🚗 / OK does here besides TNT: { kind: 'friend', creature } or { kind: 'car', car } or null.
 * `car` is the car the input style would get into (nearestCar(), or carAhead() for the remote);
 * whichever of the car and the animal is closer wins.
 */
function nearbyInteraction(car) {
  const friend = creatureNearby();
  if (friend && (!car || friend.dist < Math.hypot(car.x - player.x, car.z - player.z))) {
    return { kind: 'friend', creature: friend.creature };
  }
  return car ? { kind: 'car', car } : null;
}

/** The middle-of-the-screen prompt for an animal in reach. */
function friendPrompt(c) {
  const T = CREATURE_TYPES[c.type], who = T.icon + ' ' + tr(T.name);
  if (c.isPet) return byInput('Press E to pat your {who}! 💕', 'Tap 🐾 Pat for your {who}! 💕', 'Press OK to pat your {who}! 💕', { who });
  return byInput('Press E to make friends with the {who}! 🐾', 'Tap 🐾 Friend to make friends with the {who}!', 'Press OK to make friends with the {who}! 🐾', { who });
}

function hearts(c) {
  const T = CREATURE_TYPES[c.type];
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    spawnParticle({
      x: c.x, y: c.y + T.size.height + 0.2, z: c.z, vx: Math.cos(a) * 1.5, vy: 2 + (i % 3), vz: Math.sin(a) * 1.5,
      life: 1.2, color: i % 2 ? [1, 0.3, 0.55] : [1, 0.6, 0.8], size: 0.09, glow: true, gravity: -1, drag: 1.5,
    });
  }
}

/** Make friends with an animal, or pat your pet. */
function befriend(c) {
  const T = CREATURE_TYPES[c.type];
  c.happy = 1.5;
  c.vy = Math.max(c.vy, 5);  // a happy jump
  hearts(c);
  playCreatureSound(c);
  if (c.isPet) {
    showToast(tr('💕 Good {who}!', { who: tr(T.name) }), 1400);
    events.emit('petPatted', c);
    return;
  }
  const old = currentPet();
  if (old) {  // the old pet goes back to play where it is
    old.isPet = false;
    old.homeX = old.x;
    old.homeZ = old.z;
  }
  c.isPet = true;
  progress.pet = c.type;
  saveProgress();
  SFX.chime();
  showToast(tr('🐾 {who} is your pet now!', { who: T.icon + ' ' + tr(T.name) }) +
    (old ? tr(' ({who} went back to play)', { who: tr(CREATURE_TYPES[old.type].name) }) : ''), 2600);
  events.emit('petAdopted', c);
}

/** Puts the pet just behind the player (after a teleport, getting out of a car, a new world…). */
function placePetNearPlayer(c) {
  const fwd = forwardOf(player.yaw), right = rightOf(player.yaw);
  const T = CREATURE_TYPES[c.type];
  c.x = player.x - fwd.x * 1.6 + right.x * 0.8;
  c.z = player.z - fwd.z * 1.6 + right.z * 0.8;
  c.y = player.y;
  if (boxHitsBlocks(c.x, c.y, c.z, T.size.halfWidth, T.size.height)) {
    c.x = player.x;
    c.z = player.z;
  }
  c.vx = c.vy = c.vz = 0;
}

/** Where the pet wants to go: follow the player, a little faster when far behind. */
function petSteering(c) {
  const dx = player.x - c.x, dz = player.z - c.z, d = Math.hypot(dx, dz);
  if (d > PET_TELEPORT_DISTANCE) {
    placePetNearPlayer(c);
    return null;
  }
  if (d < PET_FOLLOW_DISTANCE) return null;
  const T = CREATURE_TYPES[c.type];
  const speed = d > 6 ? Math.max(T.speed * 2.5, 7) : Math.max(T.speed * 1.6, 3.5);
  return { x: dx / d, z: dz / d, speed };
}

/** Height of a car type's roof, for the pet to sit on. */
function carRoofY(type) {
  const t = CAR_TYPES[type];
  if (t.roofY === undefined) t.roofY = t.lift + Math.max(...t.parts.filter(p => !p.glow).map(p => p.box[4]));
  return t.roofY;
}

function initPets() {
  events.on('carEntered', car => {
    const pet = currentPet();
    if (!pet) return;
    pet.riding = car;
    playCreatureSound(pet);
    events.emit('petRide', car);
  });
  events.on('carExited', () => {
    const pet = currentPet();
    if (!pet || !pet.riding) return;
    pet.riding = null;
    placePetNearPlayer(pet);
  });
  // A new world (or a reload): the pet comes along. Registered after spawnCreatures.
  events.on('worldStarted', () => {
    if (progress.pet < 0 || !CREATURE_TYPES[progress.pet]) return;
    const pet = makeCreature(progress.pet, player.x, player.y, player.z);
    pet.isPet = true;
    creatures.push(pet);
    placePetNearPlayer(pet);
  });
}
