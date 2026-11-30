'use strict';
/* The simulation step: player and car physics, pads, TNT fuses, particles, orbs and the camera. */

function updatePlayer(dt) {
  const fwd = forwardOf(player.yaw), right = rightOf(player.yaw);
  const moveF = (isForwardHeld() ? 1 : 0) - (isBackHeld() ? 1 : 0);
  const moveS = game.remoteMode ? 0 : (isRightHeld() ? 1 : 0) - (isLeftHeld() ? 1 : 0);  // remote: ⬅️➡️ turn instead
  let dx = fwd.x * moveF + right.x * moveS;
  let dz = fwd.z * moveF + right.z * moveS;
  const len = Math.hypot(dx, dz);
  if (len > 1) { dx /= len; dz /= len; }  // diagonals aren't faster

  const M = PLAYER_MOVE;
  const running = isRunHeld();
  const speed = player.flying ? (running ? M.flyRunSpeed : M.flySpeed)
    : player.hero ? (running ? M.heroRunSpeed : M.heroSpeed)
    : (running ? M.runSpeed : M.walkSpeed);

  // Ease the horizontal velocity toward the wanted one.
  let accel = player.flying ? M.flyAccel : player.onGround ? M.groundAccel : M.airAccel;
  if (player.boostTimer > 0) {
    accel = M.boostedAccel;
    player.boostTimer -= dt;
  }
  const k = Math.min(1, accel * dt);
  player.vx += (dx * speed - player.vx) * k;
  player.vz += (dz * speed - player.vz) * k;

  if (player.flying) {
    const wantVy = (isFlyUpHeld() ? speed * 0.75 : 0) - (isDownHeld() ? speed * 0.75 : 0);
    player.vy += (wantVy - player.vy) * Math.min(1, 8 * dt);
  } else {
    player.vy -= worldTheme.gravity * dt;
    if (player.vy < -M.maxFallSpeed) player.vy = -M.maxFallSpeed;
    if (keys.Space && player.onGround) {
      player.vy = player.hero ? M.heroJumpSpeed : M.jumpSpeed;
      player.onGround = false;
      player.groundGrace = 0;
    }
  }

  const fallSpeed = player.vy;
  moveEntity(player, player.vx * dt, player.vy * dt, player.vz * dt, PLAYER_SIZE.halfWidth, PLAYER_SIZE.height);
  if (player.y > WORLD_HEIGHT + 30) {  // flying ceiling
    player.y = WORLD_HEIGHT + 30;
    player.vy = Math.min(player.vy, 0);
  }
  player.groundGrace = player.onGround ? 0.12 : player.groundGrace - dt;
  player.stepOffset *= Math.exp(-14 * dt);

  if (player.onGround && fallSpeed < -M.hardLandingSpeed) hardLanding();

  if (player.onGround) {
    const under = getBlock(Math.floor(player.x), Math.floor(player.y - 0.05), Math.floor(player.z));
    if (under === BLOCK.BOOST && player.boostCooldown <= 0) boostPlayer(fwd);
  }
  if (player.boostCooldown > 0) player.boostCooldown -= dt;
  if (player.y < -5) goHome();
}

/** Landing after a big fall: no damage, just a fun effect (heroes) or a gentle "oof". */
function hardLanding() {
  if (player.hero) {
    SFX.thud();
    game.shake = Math.max(game.shake, 0.35);
    for (let i = 0; i < 24; i++) {  // shockwave ring
      const a = i / 24 * 6.283;
      spawnParticle({
        x: player.x, y: player.y + 0.1, z: player.z,
        vx: Math.cos(a) * 6, vy: 1.5, vz: Math.sin(a) * 6,
        life: 0.6, color: [1, 0.85, 0.3], size: 0.1, glow: true, gravity: 0, drag: 3,
      });
    }
    if (cooldowns.landingToast <= 0) {
      showToast(tr('💪 SUPERHERO LANDING!'), 1200);
      cooldowns.landingToast = 4;
    }
  } else {
    SFX.bonk();
    game.shake = Math.max(game.shake, 0.3);
    if (cooldowns.landingToast <= 0) {
      showToast(byInput('Oof! Hero Mode (H) = safe landings!', 'Oof! Hero Mode 🦸 = safe landings!', 'Oof! Hero Mode (🟡) = safe landings!'), 1800);
      cooldowns.landingToast = 6;
    }
  }
}

/** Standing on a Turbo Boost Pad: fling the player the way they're moving (or facing). */
function boostPlayer(fwd) {
  let bx = player.vx, bz = player.vz;
  const len = Math.hypot(bx, bz);
  if (len < 0.5) { bx = fwd.x; bz = fwd.z; } else { bx /= len; bz /= len; }
  player.vx = bx * PLAYER_MOVE.boostPadSpeed;
  player.vz = bz * PLAYER_MOVE.boostPadSpeed;
  player.vy = PLAYER_MOVE.boostPadLift;
  player.boostTimer = 0.7;
  player.boostCooldown = 0.6;
  SFX.whoosh();
  showToast(tr('🚀 TURBO BOOST!'), 1000);
  for (let i = 0; i < 20; i++) {
    spawnParticle({
      x: player.x, y: player.y + 0.2, z: player.z,
      vx: randSpread(4), vy: Math.random() * 3, vz: randSpread(4),
      life: 0.5, color: [1, 0.7, 0.1], size: 0.08, glow: true, gravity: 0, drag: 2,
    });
  }
}

/** One car's physics. `driven` is true for the car the player is in (it reads the controls). */
function updateCar(car, dt, driven) {
  const T = CAR_TUNING;
  let throttle = 0, steer = 0;
  car.turboOn = false;
  if (driven) {
    throttle = (isForwardHeld() ? 1 : 0) - (isBackHeld() ? 1 : 0);
    steer = (isLeftHeld() ? 1 : 0) - (isRightHeld() ? 1 : 0);
    car.turboOn = isRunHeld() && throttle > 0 && car.battery > T.minBattery;
  }

  // Speed: accelerate, brake, reverse or roll to a stop. A flat battery limits you to eco speed.
  const hasPower = car.battery > T.minBattery;
  const typeSpeed = CAR_TYPES[car.type].speed;  // faster special cars (js/cars.js)
  const topSpeed = hasPower ? (car.turboOn ? T.turboSpeed : T.maxSpeed) * typeSpeed : T.ecoSpeed;
  const accel = car.turboOn ? T.turboAccel : T.accel;
  if (throttle > 0) {
    const wanted = topSpeed * Math.min(1, throttle * 1.3);
    if (car.speed < 0) car.speed += T.brake * dt;
    else if (car.speed < wanted) car.speed = Math.min(wanted, car.speed + accel * dt);
  } else if (throttle < 0) {
    if (car.speed > 0) car.speed -= T.brake * dt;
    else if (car.speed > -T.reverseSpeed) car.speed = Math.max(-T.reverseSpeed, car.speed - T.reverseAccel * dt);
  } else {
    const friction = (car.onGround ? T.rollingFriction : T.airFriction) * dt;
    car.speed = Math.abs(car.speed) <= friction ? 0 : car.speed - Math.sign(car.speed) * friction;
  }
  // Ease back down after turbo or a boost pad.
  const cap = car.speed >= 0 ? topSpeed : T.reverseSpeed;
  if (Math.abs(car.speed) > cap) {
    car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed) - cap, T.overspeedDecel * dt);
  }

  // Battery.
  if (driven && throttle !== 0) car.battery -= (car.turboOn ? T.turboDrainPerSec : T.drainPerSec) * dt;
  car.battery = clamp(car.battery + T.regenPerSec * dt, 0, 100);

  // Steering: needs some speed, gets gentler the faster you go, reversed when backing up.
  if (steer) {
    const speedFactor = clamp(car.speed / 5, -1, 1);
    const rate = 2.4 / (1 + Math.abs(car.speed) / 35);
    const newYaw = car.yaw + steer * rate * speedFactor * dt;
    if (!carHitsBlocks(car.x, car.y, car.z, newYaw)) car.yaw = newYaw;
  }

  car.vy -= worldTheme.gravity * dt;
  if (car.vy < -50) car.vy = -50;
  const fwd = forwardOf(car.yaw);
  const hitWall = moveCar(car, fwd.x * car.speed * dt, car.vy * dt, fwd.z * car.speed * dt);
  if (hitWall) {
    if (driven && Math.abs(car.speed) > 7 && cooldowns.bump <= 0) {
      SFX.bump();
      game.shake = Math.max(game.shake, 0.2);
      cooldowns.bump = 0.5;
    }
    car.speed *= 0.5;
  }
  if (!car.onGround) car.groundGrace -= dt;
  car.stepOffset *= Math.exp(-10 * dt);

  // Visual pitch: nose up after climbing a step, or follow the vertical speed in the air.
  let pitchTarget = car.onGround ? clamp(-car.stepOffset * 0.5, -0.3, 0.3) : clamp(car.vy * 0.03, -0.4, 0.4);
  if (car.speed < 0) pitchTarget = -pitchTarget;
  car.pitch += (pitchTarget - car.pitch) * Math.min(1, 8 * dt);
  if (car.boostCooldown > 0) car.boostCooldown -= dt;

  updateCarPads(car, dt, driven, fwd);

  // Turbo: cyan sparks from the two rear corners.
  if (car.turboOn && Math.abs(car.speed) > 2) {
    const right = rightOf(car.yaw);
    for (let i = 0; i < 3; i++) {
      const side = Math.random() < 0.5 ? -0.8 : 0.8;
      spawnParticle({
        x: car.x - fwd.x * 1.8 + right.x * side, y: car.y + 0.35 + Math.random() * 0.3, z: car.z - fwd.z * 1.8 + right.z * side,
        vx: -fwd.x * 4 + randSpread(3), vy: Math.random() * 2.5, vz: -fwd.z * 4 + randSpread(3),
        life: 0.35 + Math.random() * 0.25, color: Math.random() < 0.7 ? [0.3, 1, 1] : [0.9, 1, 1], size: 0.07,
        glow: true, gravity: -2, drag: 1,
      });
    }
  }
  if (car.y < -5) {  // fell out of the world somehow
    car.y = surfaceY(car.x, car.z) + 1;
    car.vy = 0;
  }
}

/** Chargers and boost pads under the car (checked under the middle and both axles). */
function updateCarPads(car, dt, driven, fwd) {
  let onCharger = false, onBoost = false;
  if (car.onGround) {
    const by = Math.floor(car.y - 0.05);
    for (const s of [0, 0.9, -0.9]) {
      const id = getBlock(Math.floor(car.x + fwd.x * s), by, Math.floor(car.z + fwd.z * s));
      if (id === BLOCK.CHARGER) onCharger = true;
      if (id === BLOCK.BOOST) onBoost = true;
    }
  }

  if (onCharger) {
    const before = car.battery;
    car.battery = Math.min(100, car.battery + CAR_TUNING.chargePerSec * dt);
    if (!car.charging && driven) {
      SFX.chime();
      showToast(tr('⚡ Supercharging!'), 1200);
      events.emit('chargeStart', car);
    }
    if (before < 100 && car.battery >= 100 && driven) {
      SFX.chime();
      showToast(tr('🔋 Battery FULL! 100%'), 1500);
    }
    if (Math.random() < 0.4) {
      spawnParticle({
        x: car.x + randSpread(1.8), y: car.y + 0.1, z: car.z + randSpread(1.8),
        vx: 0, vy: 2 + Math.random() * 2, vz: 0,
        life: 0.6, color: [0.3, 1, 0.6], size: 0.06, glow: true, gravity: 0, drag: 0,
      });
    }
  }
  car.charging = onCharger;

  if (onBoost && car.boostCooldown <= 0) {
    const dir = car.speed < -0.5 ? -1 : 1;  // boosts work backwards too
    car.speed = dir * Math.max(Math.abs(car.speed), CAR_TUNING.boostPadSpeed);
    car.vy = Math.max(car.vy, 6);
    car.boostCooldown = 0.8;
    if (driven) {
      SFX.whoosh();
      showToast(tr('🚀 TURBO BOOST PAD!'), 1000);
      events.emit('boostPad', car);
    }
    for (let i = 0; i < 30; i++) {
      spawnParticle({
        x: car.x, y: car.y + 0.3, z: car.z,
        vx: randSpread(6), vy: Math.random() * 4, vz: randSpread(6),
        life: 0.6, color: [1, 0.7, 0.1], size: 0.1, glow: true, gravity: 0, drag: 2,
      });
    }
  }
}

function updateTNT(dt) {
  for (const [key, tnt] of litTNT) {
    const before = tnt.fuse;
    tnt.fuse -= dt;
    // Tick four times a second (skipped when many are lit, so it isn't a wall of noise).
    if (litTNT.size < 5 && Math.floor(before * 4) !== Math.floor(tnt.fuse * 4)) SFX.tick();
    if (tnt.fuse <= 0) {
      litTNT.delete(key);
      if (getBlock(tnt.x, tnt.y, tnt.z) === BLOCK.TNT) {  // it may have been broken meanwhile
        setBlock(tnt.x, tnt.y, tnt.z, BLOCK.AIR);
        explode(tnt.x + 0.5, tnt.y + 0.5, tnt.z + 0.5, 4, 1);
      }
    }
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {  // swap-remove
      particles[i] = particles[particles.length - 1];
      particles.pop();
      continue;
    }
    p.vy -= p.gravity * dt;
    if (p.drag) {
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      p.vz *= k;
    }
    const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;
    if (!p.glow && isSolid(Math.floor(nx), Math.floor(ny), Math.floor(nz))) {  // bounce
      p.vy *= -0.3;
      p.vx *= 0.5;
      p.vz *= 0.5;
    } else {
      p.x = nx;
      p.y = ny;
      p.z = nz;
    }
  }
}

/** Collecting an orb turns Hero Mode on (or, if it's already on, just sparkles) and tops up the car. */
function updateOrbs(dt) {
  const car = player.driving;
  for (const orb of orbs) {
    if (!orb.active) {
      orb.respawnTimer -= dt;
      if (orb.respawnTimer <= 0) placeOrbRandomly(orb);
      continue;
    }
    const px = car ? car.x : player.x;
    const py = car ? car.y + 0.6 : player.y + 0.9;
    const pz = car ? car.z : player.z;
    if (Math.hypot(orb.x - px, orb.y - py, orb.z - pz) >= (car ? 2.4 : 1.6)) continue;

    orb.active = false;
    orb.respawnTimer = 25;
    SFX.orb();
    for (let i = 0; i < 30; i++) {
      spawnParticle({
        x: orb.x, y: orb.y, z: orb.z,
        vx: randSpread(7), vy: randSpread(7), vz: randSpread(7),
        life: 0.7, color: Math.random() < 0.5 ? [1, 0.85, 0.2] : [0.3, 1, 1], size: 0.08, glow: true, gravity: 0, drag: 2,
      });
    }
    if (!player.hero) setHeroMode(true);
    else showToast(tr('✨ Hero Power Orb! +Battery'), 1200);
    if (car) car.battery = Math.min(100, car.battery + 25);
    events.emit('orbCollected', orb);
  }
}

/**
 * First person when walking. When driving, a chase cam behind the car that is pulled in
 * front of any wall between it and the car, and eased toward its spot (snaps when dt >= 1).
 */
function updateCamera(dt) {
  let ex, ey, ez, fx, fy, fz;
  const car = player.driving;
  if (car) {
    const heading = forwardOf(car.yaw + camera.orbit);  // car heading, turned by the orbit
    const tx = car.x, ty = car.y + car.stepOffset + 1.4, tz = car.z;  // what we look at
    const ox = -heading.x * 7.2, oy = 2.6, oz = -heading.z * 7.2;           // offset behind and above
    const len = Math.hypot(ox, oy, oz);
    const ux = ox / len, uy = oy / len, uz = oz / len;
    const hit = raycast(tx, ty, tz, ux, uy, uz, len);
    const dist = hit ? Math.max(1.0, hit.t - 0.3) : len;

    const wx = tx + ux * dist, wy = ty + uy * dist, wz = tz + uz * dist;
    const k = hit || dt >= 1 ? 1 : 1 - Math.exp(-9 * dt);
    const chase = camera.chase;
    chase.x += (wx - chase.x) * k;
    chase.y += (wy - chase.y) * k;
    chase.z += (wz - chase.z) * k;

    ex = chase.x; ey = chase.y; ez = chase.z;
    // Look at a point 3 blocks ahead of the car.
    const lx = tx + heading.x * 3 - ex, ly = ty - ey, lz = tz + heading.z * 3 - ez;
    const ll = Math.hypot(lx, ly, lz) || 1;
    fx = lx / ll; fy = ly / ll; fz = lz / ll;
    camera.orbit *= Math.exp(-1.2 * dt);  // drift back behind the car
  } else {
    const eye = eyePosition(), dir = lookDirection();
    [ex, ey, ez] = eye;
    [fx, fy, fz] = dir;
    camera.chase.x = ex;
    camera.chase.y = ey;
    camera.chase.z = ez;
  }

  if (game.shake > 0.01) {
    ex += (Math.random() - 0.5) * game.shake * 0.5;
    ey += (Math.random() - 0.5) * game.shake * 0.5;
    ez += (Math.random() - 0.5) * game.shake * 0.5;
  }
  camera.x = ex; camera.y = ey; camera.z = ez;
  camera.fx = fx; camera.fy = fy; camera.fz = fz;

  // Widen the field of view at speed for a sense of rush.
  let targetFov;
  if (car) targetFov = BASE_FOV + clamp(Math.abs(car.speed) - 12, 0, 22) * 0.7;
  else targetFov = BASE_FOV + clamp(Math.hypot(player.vx, player.vz) - 8, 0, 20) * 0.6;
  camera.fov += (targetFov - camera.fov) * Math.min(1, 4 * dt);
}

function update(dt) {
  game.time += dt;

  const driving = player.driving;
  if (driving) {
    updateCar(driving, dt, true);
    player.x = driving.x;
    player.y = driving.y;
    player.z = driving.z;
  } else {
    if (game.remoteMode) updateRemote(dt);
    updatePlayer(dt);
  }
  for (const car of cars) if (car !== player.driving) updateCar(car, dt, false);

  updateTNT(dt);
  updateParticles(dt);
  updateOrbs(dt);
  for (let i = beams.length - 1; i >= 0; i--) {
    beams[i].life -= dt;
    if (beams[i].life <= 0) beams.splice(i, 1);
  }
  for (const cloud of clouds) {
    cloud.x += 1.3 * dt;
    if (cloud.x > WORLD_X + 50) cloud.x = -50;
  }

  if (cooldowns.blast > 0) cooldowns.blast -= dt;
  if (cooldowns.bump > 0) cooldowns.bump -= dt;
  if (cooldowns.landingToast > 0) cooldowns.landingToast -= dt;
  game.shake *= Math.exp(-6 * dt);

  updateCamera(dt);

  if (player.driving) {
    game.target = null;
  } else {
    const eye = eyePosition(), dir = lookDirection();
    game.target = raycast(eye[0], eye[1], eye[2], dir[0], dir[1], dir[2], PLAYER_MOVE.reach);
  }
  updateMotor(player.driving);

  events.emit('update', dt);  // features hook in here (race timing, missions, …)

  game.saveTimer += dt;
  if (game.saveTimer > AUTOSAVE_SECONDS) {
    game.saveTimer = 0;
    saveGame();
  }
}
