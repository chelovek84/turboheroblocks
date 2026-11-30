'use strict';
/*
 * Player actions: driving, summoning cars, going home, hero powers, TNT, breaking and
 * building. Nothing here can hurt the player: explosions only push things around.
 */

function setHeroMode(on, quiet) {
  player.hero = on;
  if (!on) player.flying = false;
  events.emit('heroMode', on);
  if (quiet) return;
  if (on) {
    SFX.hero();
    showToast(tr('🦸 HERO MODE ON! Super powers!'));
  } else {
    showToast(tr('🙂 Hero Mode off'));
  }
}

/** Unit vector the player is looking along. */
function lookDirection() {
  const cp = Math.cos(player.pitch);
  return [-Math.sin(player.yaw) * cp, Math.sin(player.pitch), -Math.cos(player.yaw) * cp];
}

function eyePosition() {
  return [player.x, player.y + PLAYER_SIZE.eyeHeight + player.stepOffset, player.z];
}

/** Closest car within 3.8 blocks (and roughly at the same height), or null. */
function nearestCar() {
  let best = null, bestDist = 3.8;
  for (const car of cars) {
    const d = Math.hypot(car.x - player.x, car.z - player.z);
    if (d < bestDist && Math.abs(car.y - player.y) < 2.5) {
      bestDist = d;
      best = car;
    }
  }
  return best;
}

function enterCar(car) {
  player.driving = car;
  player.flying = false;
  camera.orbit = 0;
  SFX.door();
  events.emit('carEntered', car);
  showToast('🚗 ' + tr(CAR_TYPES[car.type].name) + '! ' + byInput('Press W to GO!', 'Press ▲ to GO!', '⬆️ = GO!  OK = get out'));
}

/** Gets out next to the car: right side, left side, behind, then in front, whichever has room. */
function exitCar() {
  const car = player.driving;
  if (!car) return;
  player.driving = null;
  car.turboOn = false;

  const right = rightOf(car.yaw), fwd = forwardOf(car.yaw);
  const spots = [
    [right.x * 1.9, right.z * 1.9],
    [-right.x * 1.9, -right.z * 1.9],
    [-fwd.x * 2.7, -fwd.z * 2.7],
    [fwd.x * 2.7, fwd.z * 2.7],
  ];
  let placed = false;
  for (const [ox, oz] of spots) {
    const px = car.x + ox, pz = car.z + oz;
    for (let dy = 0; dy <= 2 && !placed; dy++) {
      const py = Math.floor(car.y) + dy;
      if (!boxHitsBlocks(px, py, pz, PLAYER_SIZE.halfWidth, PLAYER_SIZE.height)) {
        player.x = px;
        player.y = py;
        player.z = pz;
        placed = true;
      }
    }
    if (placed) break;
  }
  if (!placed) {  // boxed in: climb out of the roof
    player.x = car.x;
    player.z = car.z;
    player.y = car.y + 1.6;
  }

  player.yaw = car.yaw;
  player.pitch = -0.15;
  player.vx = player.vy = player.vz = 0;
  player.stepOffset = 0;
  SFX.door();
  events.emit('carExited', car);
}

/** Makes a new car appear in front of the player. The oldest car goes if there are too many. */
function summonEV() {
  if (player.driving) return;
  const fwd = forwardOf(player.yaw);
  const x = clamp(player.x + fwd.x * 4.5, 3, WORLD_X - 3);
  const z = clamp(player.z + fwd.z * 4.5, 3, WORLD_Z - 3);
  const yaw = player.yaw;

  // Find a free spot with ground under it, from a little above to a little below the player.
  let y = -1;
  for (let ty = Math.floor(player.y) + 3; ty >= Math.max(1, Math.floor(player.y) - 8); ty--) {
    if (!carHitsBlocks(x, ty, z, yaw) && carHitsBlocks(x, ty - 1, z, yaw)) {
      y = ty;
      break;
    }
  }
  if (y < 0) y = surfaceY(x, z);

  // Which car: a newly unlocked one first, otherwise take turns through every unlocked type.
  // Starter cars come in their own colour the first three times, then in random colours;
  // unlocked special cars always wear their signature colour.
  let type;
  if (progress.newCars.length) {
    type = progress.newCars.shift();
  } else {
    const types = unlockedCarTypes();
    type = types[game.summonCount % types.length];
  }
  game.summonCount++;
  const carType = CAR_TYPES[type];
  const color = !carType.starter || game.summonCount <= 3 ? carType.color : CAR_COLORS[(Math.random() * CAR_COLORS.length) | 0];
  const car = makeCar(x, y, z, yaw, type, color, 100);

  if (cars.length >= CAR_TUNING.maxCars) {
    let oldestIndex = -1, oldestBorn = 1e9;
    cars.forEach((c, i) => {
      if (c !== player.driving && c.born < oldestBorn) {
        oldestBorn = c.born;
        oldestIndex = i;
      }
    });
    if (oldestIndex >= 0) cars.splice(oldestIndex, 1);
  }
  cars.push(car);

  SFX.horn();
  for (let i = 0; i < 30; i++) {
    spawnParticle({
      x: x + randSpread(3), y: y + Math.random() * 1.5, z: z + randSpread(3),
      vx: randSpread(4), vy: Math.random() * 4, vz: randSpread(4),
      life: 0.7, color: [0.3, 1, 1], size: 0.09, glow: true, gravity: 0, drag: 1,
    });
  }
  showToast(tr('⚡ Summoned a {car}!', { car: carType.icon + ' ' + tr(carType.name) }));
  events.emit('carSummoned', car);
}

/** R / 🏠: back to the spawn point, from anywhere. */
function goHome() {
  if (player.driving) exitCar();
  const home = homePoint();
  player.x = home.x;
  player.z = home.z;
  player.y = surfaceY(player.x, player.z);
  player.vx = player.vy = player.vz = 0;
  player.flying = false;
  player.yaw = home.yaw;
  player.pitch = 0;
  player.stepOffset = 0;
  SFX.whoosh();
  showToast(tr('🏠 Back home!'));
}

/** Lights a TNT block with a fuse of `fuse` seconds (an already lit one keeps the shorter fuse). */
function igniteTNT(x, y, z, fuse) {
  const key = blockIndex(x, y, z);
  const existing = litTNT.get(key);
  if (existing) {
    existing.fuse = Math.min(existing.fuse, fuse);
    return;
  }
  litTNT.set(key, { x, y, z, fuse });
}

/**
 * Removes the blocks in a sphere (never the bottom layer, y = 0), lights any TNT in it,
 * throws debris and sparks, shakes the camera and pushes the player and cars away.
 */
function explode(cx, cy, cz, radius, power) {
  const R = Math.ceil(radius);
  const bx = Math.floor(cx), by = Math.floor(cy), bz = Math.floor(cz);
  for (let dy = -R; dy <= R; dy++) {
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const x = bx + dx, y = by + dy, z = bz + dz;
        if (y < 1 || y >= WORLD_HEIGHT || x < 0 || z < 0 || x >= WORLD_X || z >= WORLD_Z) continue;
        const ex = x + 0.5 - cx, ey = y + 0.5 - cy, ez = z + 0.5 - cz;
        if (ex * ex + ey * ey + ez * ez > radius * radius) continue;
        const id = world[blockIndex(x, y, z)];
        if (!id) continue;
        if (id === BLOCK.TNT) {  // chain reaction
          igniteTNT(x, y, z, 0.3 + Math.random() * 0.4);
          continue;
        }
        setBlock(x, y, z, BLOCK.AIR);
        if (Math.random() < 0.4) {  // debris
          const len = Math.hypot(ex, ey, ez) || 1;
          spawnParticle({
            x: x + 0.5, y: y + 0.5, z: z + 0.5,
            vx: ex / len * (3 + Math.random() * 6), vy: 3 + Math.random() * 7, vz: ez / len * (3 + Math.random() * 6),
            life: 1.2 + Math.random() * 0.8, color: blockParticleColor(id), size: 0.13 + Math.random() * 0.08,
            glow: false, gravity: 20,
          });
        }
      }
    }
  }

  // Fireball: sparks in random directions on a sphere.
  for (let i = 0; i < 45; i++) {
    const angle = Math.random() * 6.283, u = Math.random() * 2 - 1, s = Math.sqrt(1 - u * u), speed = 3 + Math.random() * 9;
    spawnParticle({
      x: cx, y: cy, z: cz,
      vx: Math.cos(angle) * s * speed, vy: u * speed + 2, vz: Math.sin(angle) * s * speed,
      life: 0.5 + Math.random() * 0.5, color: Math.random() < 0.5 ? [1, 0.8, 0.2] : [1, 0.4, 0.1], size: 0.18,
      glow: true, gravity: 2, drag: 2,
    });
  }
  SFX.boom(power);
  game.shake = Math.max(game.shake, 0.5 * power + 0.3);
  events.emit('explosion', { x: cx, y: cy, z: cz, power });

  // Knockback (no damage, ever).
  const pushRadius = radius + 3;
  if (!player.driving) {
    const ex = player.x - cx, ey = player.y + 0.9 - cy, ez = player.z - cz;
    const d = Math.hypot(ex, ey, ez) || 1;
    if (d < pushRadius) {
      const f = (pushRadius - d) / pushRadius;
      player.vx += ex / d * f * 14;
      player.vz += ez / d * f * 14;
      player.vy = Math.max(player.vy, 5 + f * 8);
      player.boostTimer = 0.6;
    }
  }
  for (const car of cars) {
    const d = Math.hypot(car.x - cx, car.y + 0.6 - cy, car.z - cz);
    if (d < pushRadius) car.vy = Math.max(car.vy, 4 + (pushRadius - d) / pushRadius * 7);
  }
}

/** F / 💥: an energy beam (Hero Mode only) that blows a small hole where it lands. */
function heroBlast() {
  if (!player.hero) {
    showToast(byInput('🦸 Press H for Hero Mode to use the Energy Blast!', '🦸 Tap Hero first to use the Energy Blast!', '🦸 Press 🟡 for Hero Mode to use the Energy Blast!'), 2200);
    return;
  }
  if (cooldowns.blast > 0) return;
  cooldowns.blast = 0.3;

  let ox, oy, oz, dx, dy, dz;
  if (player.driving) {  // fire from the car's nose, straight ahead
    const car = player.driving;
    dx = -Math.sin(car.yaw);
    dz = -Math.cos(car.yaw);
    dy = -0.03;
    ox = car.x + dx * 2;
    oy = car.y + 0.9;
    oz = car.z + dz * 2;
  } else {
    const eye = eyePosition(), dir = lookDirection();
    [dx, dy, dz] = dir;
    ox = eye[0];
    oy = eye[1] - 0.15;
    oz = eye[2];
  }

  const RANGE = 80;
  const hit = raycast(ox, oy, oz, dx, dy, dz, RANGE);
  const length = hit ? hit.t : RANGE;
  beams.push({
    x0: ox + dx * 0.6, y0: oy + dy * 0.6 - 0.1, z0: oz + dz * 0.6,
    x1: ox + dx * length, y1: oy + dy * length, z1: oz + dz * length,
    life: 0.28, maxLife: 0.28,
  });
  SFX.laser();
  if (hit) explode(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, 2.4, 0.6);
}

function breakBlock() {
  const t = game.target;
  if (!t) return;
  if (t.y <= 0) {  // the bottom layer is unbreakable, so you can't fall out of the world
    SFX.bonk();
    return;
  }
  const id = t.id;
  setBlock(t.x, t.y, t.z, BLOCK.AIR);
  SFX.pop();
  events.emit('blockBroken', { x: t.x, y: t.y, z: t.z, id });
  const color = blockParticleColor(id);
  for (let i = 0; i < 12; i++) {
    spawnParticle({
      x: t.x + 0.2 + Math.random() * 0.6, y: t.y + 0.2 + Math.random() * 0.6, z: t.z + 0.2 + Math.random() * 0.6,
      vx: randSpread(5), vy: Math.random() * 5 + 1, vz: randSpread(5),
      life: 0.6 + Math.random() * 0.5, color, size: 0.08 + Math.random() * 0.05, glow: false, gravity: 20,
    });
  }
}

/** Places the selected block against the targeted face, unless it would trap the player or a car. */
function placeBlock() {
  const t = game.target;
  if (!t) return;
  const x = t.x + t.nx, y = t.y + t.ny, z = t.z + t.nz;
  if (x < 0 || z < 0 || x >= WORLD_X || z >= WORLD_Z || y < 1 || y >= WORLD_HEIGHT) return;
  if (world[blockIndex(x, y, z)]) return;

  const hw = PLAYER_SIZE.halfWidth;
  const overlapsPlayer = x < player.x + hw && x + 1 > player.x - hw &&
                         z < player.z + hw && z + 1 > player.z - hw &&
                         y < player.y + PLAYER_SIZE.height && y + 1 > player.y;
  if (overlapsPlayer) {
    SFX.bonk();
    return;
  }
  for (const car of cars) {
    if (blockOverlapsCar(x, y, z, car)) {
      SFX.bonk();
      return;
    }
  }
  setBlock(x, y, z, game.selectedSlot + 1);
  SFX.place();
  events.emit('blockPlaced', { x, y, z, id: game.selectedSlot + 1 });
}

/** E / 🚗: get out of the car, else light the targeted TNT, else make friends with an animal or get into a car. */
function interact() {
  if (player.driving) {
    exitCar();
    return;
  }
  const t = game.target;
  if (t && t.id === BLOCK.TNT) {
    if (!litTNT.has(blockIndex(t.x, t.y, t.z))) {
      igniteTNT(t.x, t.y, t.z, 2.0);
      showToast(tr('💥 TNT lit! Run away!'), 1500);
    }
    return;
  }
  const near = nearbyInteraction(nearestCar());  // an animal or a car, whichever is closer (js/pets.js)
  if (!near) return;
  if (near.kind === 'friend') befriend(near.creature);
  else enterCar(near.car);
}

/** Space: hop + horn while driving; in Hero Mode a quick double tap toggles flying. */
function jumpPressed() {
  if (player.driving) {
    const car = player.driving;
    SFX.horn();
    if (car.groundGrace > 0) {
      car.vy = 7;
      car.groundGrace = 0;
    }
    return;
  }
  const now = performance.now();
  if (player.hero && now - game.lastSpaceTap < PLAYER_MOVE.doubleTapMs) {
    player.flying = !player.flying;
    events.emit(player.flying ? 'flyStart' : 'flyStop');
    if (player.flying) {
      player.vy = 4;
      showToast(byInput('✈️ SUPER FLIGHT! Space = up, C = down', '✈️ SUPER FLIGHT! ⬆️ up, ⬇️ down', '✈️ SUPER FLIGHT! ▲ up, ▼ down'), 1800);
      SFX.whoosh();
    } else {
      showToast(tr('🦸 Landing mode'), 1000);
    }
    game.lastSpaceTap = 0;
  } else {
    game.lastSpaceTap = now;
  }
}

function toggleMute() {
  setMuted(!muted);
  showToast(tr(muted ? '🔇 Sound OFF' : '🔊 Sound ON'), 1000);
}
