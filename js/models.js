'use strict';
/*
 * What the moving things look like. Each frame, buildEntityBatches() refills the opaque
 * and glow batches with boxes for the cars, orbs, particles, clouds, lit TNT and beams.
 *
 * Car models (boxes, wheels, colours) live in js/cars.js.
 */

/** Pushes a model's boxes (car or creature parts, see js/cars.js) with the current transform. */
function drawParts(parts, bodyColor) {
  const flashPhase = Math.floor(game.time * 6) % 2;
  for (const part of parts) {
    if (part.flash !== undefined && part.flash !== flashPhase) continue;
    const c = part.color;
    const color = c === 'body' ? bodyColor : typeof c === 'string' ? CAR_PALETTE[c] : c;
    const b = part.box;
    pushBox(part.glow ? glowBatch : opaqueBatch, b[0], b[1], b[2], b[3], b[4], b[5], color, part.glow);
  }
}

function drawCar(car) {
  const type = CAR_TYPES[car.type] || CAR_TYPES[0];
  const y = car.y + car.stepOffset;
  setTransform(car.x, y, car.z, car.yaw, car.pitch);

  // Four wheels with silver hub caps.
  const w = CAR_WHEELS[type.wheels];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x0 = sx < 0 ? -w.outer : w.inner, x1 = sx < 0 ? -w.inner : w.outer, zc = sz * w.axleZ;
      pushBox(opaqueBatch, x0, 0, zc - w.halfLength, x1, w.height, zc + w.halfLength, CAR_PALETTE.dark);
      const hx0 = sx < 0 ? -w.outer - 0.04 : w.outer, hx1 = sx < 0 ? -w.outer : w.outer + 0.04;
      pushBox(opaqueBatch, hx0, w.hubY0, zc - w.hubHalf, hx1, w.hubY1, zc + w.hubHalf, CAR_PALETTE.hub);
    }
  }

  if (type.lift) setTransform(car.x, y + type.lift, car.z, car.yaw, car.pitch);
  drawParts(type.parts, car.color);
  if (type.lift) setTransform(car.x, y, car.z, car.yaw, car.pitch);

  // Headlight beams at night (the player's car): three glowing slabs, wider and fainter ahead.
  const night = nightAmount();
  if (night > 0.05 && car === player.driving) {
    const k = night;
    pushBox(glowBatch, -0.75, 0.05, -4.2, 0.75, 0.85, -1.95, [0.32 * k, 0.3 * k, 0.22 * k], true);
    pushBox(glowBatch, -1.2, 0.05, -7, 1.2, 0.95, -4.2, [0.22 * k, 0.21 * k, 0.15 * k], true);
    pushBox(glowBatch, -1.7, 0.05, -10, 1.7, 1.05, -7, [0.12 * k, 0.11 * k, 0.08 * k], true);
  }

  if (car.turboOn) {  // flickering exhaust flame
    pushBox(glowBatch, -0.7, 0.3, 1.7, 0.7, 0.7, 2.4 + Math.random() * 0.6, [0.1, 0.6, 0.7], true);
  }
  if (car.charging) {  // pulsing green light above the car
    const s = 0.25 + Math.sin(game.time * 8) * 0.05;
    resetTransform();
    pushBox(glowBatch, car.x - s, car.y + 2.0 - s, car.z - s, car.x + s, car.y + 2.0 + s, car.z + s, [0.2, 1, 0.4], true);
  }
}

/** An animal (js/creatures.js). Pets ride on the roof of the car and wear a little pink heart. */
function drawCreature(c) {
  const T = CREATURE_TYPES[c.type];
  if (c.riding) {
    const car = c.riding;
    setTransform(car.x, car.y + car.stepOffset + carRoofY(car.type), car.z, car.yaw, car.pitch);
  } else {
    const bob = T.hops ? 0 : Math.abs(Math.sin(c.phase)) * 0.05;  // waddle
    setTransform(c.x, c.y + c.stepOffset + bob, c.z, c.yaw, 0);
  }
  drawParts(T.parts, null);
  if (c.isPet || c.happy > 0) {
    const h = T.size.height + 0.35 + Math.sin(game.time * 3) * 0.06;
    const s = c.happy > 0 ? 0.13 : 0.08;
    pushBox(glowBatch, -s, h - s, -s, s, h + s, s, [0.9, 0.2, 0.45], true);
  }
}

/** Spinning gold cube with a red core, inside a slowly counter-rotating glow. */
function drawOrb(orb) {
  const t = game.time;
  const y = orb.y + Math.sin(t * 2.2 + orb.phase) * 0.25;  // bob up and down
  setTransform(orb.x, y, orb.z, t * 1.6 + orb.phase, 0.6);
  pushBox(opaqueBatch, -0.28, -0.28, -0.28, 0.28, 0.28, 0.28, [1, 0.82, 0.15]);
  pushBox(opaqueBatch, -0.12, -0.12, -0.31, 0.12, 0.12, 0.31, [1, 0.3, 0.2]);
  const s = 0.48 + Math.sin(t * 5 + orb.phase) * 0.06;
  setTransform(orb.x, y, orb.z, -t * 1.1, 0);
  pushBox(glowBatch, -s, -s, -s, s, s, s, [0.12, 0.4, 0.45], true);
}

/** A crackling chain of glowing cubes, alternating cyan and gold, fading out. */
function drawBeam(beam) {
  const fade = beam.life / beam.maxLife;
  const dx = beam.x1 - beam.x0, dy = beam.y1 - beam.y0, dz = beam.z1 - beam.z0;
  const length = Math.hypot(dx, dy, dz);
  const n = Math.min(160, Math.ceil(length / 0.35));
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = beam.x0 + dx * u, y = beam.y0 + dy * u, z = beam.z0 + dz * u;
    const s = (0.1 + 0.05 * Math.sin(i * 1.3 + game.time * 40)) * (0.5 + fade);
    const color = i % 2 ? [0.3 * fade, 1 * fade, 1 * fade] : [1 * fade, 0.8 * fade, 0.2 * fade];
    pushBox(glowBatch, x - s, y - s, z - s, x + s, y + s, z + s, color, true);
    if (i % 3 === 0) {  // white-hot core
      const s2 = s * 0.45;
      pushBox(glowBatch, x - s2, y - s2, z - s2, x + s2, y + s2, z + s2, [fade, fade, fade], true);
    }
  }
}

/**
 * The sky: stars fading in at night, and the sun and moon travelling across the sky (js/daynight.js).
 * Everything is drawn at a fixed distance around the camera, closer than the fog starts, and
 * moves with it, so it looks infinitely far away. Star directions come from hash2, not
 * Math.random, so drawing never changes the game's random sequence.
 */
const SKY_DISTANCE = 34;
const STARS = (() => {
  const stars = [];
  for (let i = 0; i < 220; i++) {
    const yaw = hash2(i, 1, 4242) * Math.PI * 2;
    const elevation = 0.3 + hash2(i, 2, 4242) * 1.2;  // stay above the horizon (and the mountains)
    const c = Math.cos(elevation);
    const b = 0.55 + hash2(i, 3, 4242) * 0.45;
    stars.push({ x: Math.sin(yaw) * c, y: Math.sin(elevation), z: Math.cos(yaw) * c, size: 0.05 + hash2(i, 4, 4242) * 0.06, color: [b, b, b * 1.05] });
  }
  return stars;
})();

function drawSky() {
  const cx = camera.x, cy = camera.y, cz = camera.z;
  const starlight = nightAmount();
  if (starlight > 0.01) {
    for (const s of STARS) {
      const x = cx + s.x * SKY_DISTANCE, y = cy + s.y * SKY_DISTANCE, z = cz + s.z * SKY_DISTANCE;
      const c = [s.color[0] * starlight, s.color[1] * starlight, s.color[2] * starlight];
      pushBox(glowBatch, x - s.size, y - s.size, z - s.size, x + s.size, y + s.size, z + s.size, c, true);
    }
  }
  if (worldTheme.dayNight) {
    const { sun, moon } = skyBodies();
    if (sun) drawSkyBody(sun, 1.5, [1, 0.85, 0.35], [0.4, 0.25, 0.05]);
    if (moon) drawSkyBody(moon, 1.0, [0.85, 0.85, 0.78], [0.12, 0.12, 0.15]);
  }
}

/** A glowing cube with a soft halo in direction `dir` from the camera (the sun or the moon). */
function drawSkyBody(dir, r, core, halo) {
  const x = camera.x + dir[0] * SKY_DISTANCE, y = camera.y + dir[1] * SKY_DISTANCE, z = camera.z + dir[2] * SKY_DISTANCE;
  pushBox(glowBatch, x - r, y - r, z - r, x + r, y + r, z + r, core, true);
  const h = r * 1.8;
  pushBox(glowBatch, x - h, y - h, z - h, x + h, y + h, z + h, halo, true);
}

function buildEntityBatches() {
  opaqueBatch.clear();
  glowBatch.clear();

  for (const car of cars) drawCar(car);
  for (const c of creatures) drawCreature(c);
  for (const orb of orbs) if (orb.active) drawOrb(orb);

  // Everything below is in world coordinates.
  resetTransform();

  // Particles shrink at the end of their life; glowing ones also fade.
  for (const p of particles) {
    const s = p.size * Math.min(1, p.life / p.maxLife * 2.5);
    if (p.glow) {
      const f = Math.min(1, p.life / p.maxLife * 2);
      pushBox(glowBatch, p.x - s, p.y - s, p.z - s, p.x + s, p.y + s, p.z + s, [p.r * f, p.g * f, p.b * f], true);
    } else {
      pushBox(opaqueBatch, p.x - s, p.y - s, p.z - s, p.x + s, p.y + s, p.z + s, [p.r, p.g, p.b], false);
    }
  }

  // Clouds are slightly over-bright so they stay white after shading.
  for (const c of clouds) pushBox(opaqueBatch, c.x, c.y, c.z, c.x + c.width, c.y + 1.6, c.z + c.depth, [1.08, 1.08, 1.1]);
  drawSky();

  // Lit TNT flashes white, faster in the last 0.7 s.
  for (const tnt of litTNT.values()) {
    const rate = tnt.fuse < 0.7 ? 18 : 7;
    if (Math.floor(tnt.fuse * rate) % 2 === 0) {
      const e = 0.04;
      pushBox(glowBatch, tnt.x - e, tnt.y - e, tnt.z - e, tnt.x + 1 + e, tnt.y + 1 + e, tnt.z + 1 + e, [0.85, 0.85, 0.85], true);
    }
  }

  for (const beam of beams) drawBeam(beam);
}
