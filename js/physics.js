'use strict';
/*
 * Collision against the voxel grid.
 *
 * The player is one axis-aligned box. A car is two boxes, one over each axle, placed
 * along its heading, so it roughly follows its rotation without rotated-box maths.
 * Both can climb 1-block steps automatically while on the ground.
 */

/** Does a box with half-width hw and height h, feet centred at (x, y, z), overlap a solid block? */
function boxHitsBlocks(x, y, z, hw, h) {
  const x0 = Math.floor(x - hw), x1 = Math.floor(x + hw - 1e-4);
  const y0 = Math.floor(y), y1 = Math.floor(y + h - 1e-4);
  const z0 = Math.floor(z - hw), z1 = Math.floor(z + hw - 1e-4);
  for (let yy = y0; yy <= y1; yy++) {
    for (let zz = z0; zz <= z1; zz++) {
      for (let xx = x0; xx <= x1; xx++) {
        if (isSolid(xx, yy, zz)) return true;
      }
    }
  }
  return false;
}

/** Tries to lift the entity onto the next block up when walking into a 1-block step. */
function tryStepUp(e, newX, newZ, hw, h) {
  if (e.groundGrace <= 0) return false;
  const stepY = Math.floor(e.y + 0.02) + 1;
  if (stepY - e.y > 1.05) return false;
  if (boxHitsBlocks(newX, stepY, newZ, hw, h) || boxHitsBlocks(e.x, stepY, e.z, hw, h)) return false;
  e.stepOffset -= stepY - e.y;  // the camera catches up smoothly
  e.y = stepY;
  return true;
}

/**
 * Moves a box entity by (dx, dy, dz), in substeps of at most 0.2 blocks so nothing tunnels
 * through walls. Each substep resolves x, then z, then y. Sets e.onGround on landing and
 * zeroes the velocity on any axis that hits something.
 */
function moveEntity(e, dx, dy, dz, hw, h) {
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.2) || 1;
  let sx = dx / steps, sy = dy / steps, sz = dz / steps;
  e.onGround = false;

  for (let i = 0; i < steps; i++) {
    if (sx) {
      const nx = e.x + sx;
      if (!boxHitsBlocks(nx, e.y, e.z, hw, h)) e.x = nx;
      else if (tryStepUp(e, nx, e.z, hw, h)) e.x = nx;
      else {
        // Snap flush against the wall.
        e.x = sx > 0 ? Math.floor(nx + hw) - hw - 0.001 : Math.floor(nx - hw) + 1 + hw + 0.001;
        e.vx = 0;
        sx = 0;
      }
    }
    if (sz) {
      const nz = e.z + sz;
      if (!boxHitsBlocks(e.x, e.y, nz, hw, h)) e.z = nz;
      else if (tryStepUp(e, e.x, nz, hw, h)) e.z = nz;
      else {
        e.z = sz > 0 ? Math.floor(nz + hw) - hw - 0.001 : Math.floor(nz - hw) + 1 + hw + 0.001;
        e.vz = 0;
        sz = 0;
      }
    }
    if (sy) {
      const ny = e.y + sy;
      if (!boxHitsBlocks(e.x, ny, e.z, hw, h)) e.y = ny;
      else {
        if (sy < 0) {
          e.y = Math.floor(ny) + 1;  // land on top of the block
          e.onGround = true;
        } else {
          e.y = Math.floor(ny + h) - h - 0.001;  // bump head
        }
        e.vy = 0;
        sy = 0;
      }
    }
  }
}

/** Does a car at (x, y, z) facing `yaw` overlap a solid block? */
function carHitsBlocks(x, y, z, yaw) {
  const { halfWidth, height, axleOffset } = CAR_TUNING;
  const fx = -Math.sin(yaw) * axleOffset, fz = -Math.cos(yaw) * axleOffset;
  return boxHitsBlocks(x + fx, y, z + fz, halfWidth, height) || boxHitsBlocks(x - fx, y, z - fz, halfWidth, height);
}

function tryCarStepUp(car, newX, newZ) {
  const stepY = Math.floor(car.y + 0.02) + 1;
  if (stepY - car.y > 1.1) return false;
  if (carHitsBlocks(newX, stepY, newZ, car.yaw) || carHitsBlocks(car.x, stepY, car.z, car.yaw)) return false;
  car.stepOffset -= stepY - car.y;
  car.y = stepY;
  return true;
}

/** Moves a car in substeps of 0.1 blocks. Returns true if it ran into a wall. */
function moveCar(car, dx, dy, dz) {
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.1) || 1;
  const sx = dx / steps, sy = dy / steps, sz = dz / steps;
  let hitWall = false, stoppedVertically = false;
  car.onGround = false;

  for (let i = 0; i < steps; i++) {
    if (sx) {
      const nx = car.x + sx;
      if (!carHitsBlocks(nx, car.y, car.z, car.yaw) || tryCarStepUp(car, nx, car.z)) car.x = nx;
      else hitWall = true;
    }
    if (sz) {
      const nz = car.z + sz;
      if (!carHitsBlocks(car.x, car.y, nz, car.yaw) || tryCarStepUp(car, car.x, nz)) car.z = nz;
      else hitWall = true;
    }
    if (sy && !stoppedVertically) {
      const ny = car.y + sy;
      if (!carHitsBlocks(car.x, ny, car.z, car.yaw)) car.y = ny;
      else {
        if (sy < 0) {
          car.y = Math.floor(ny) + 1;
          car.onGround = true;
          car.groundGrace = 0.15;
        }
        car.vy = 0;
        stoppedVertically = true;
      }
    }
  }
  return hitWall;
}

/** Would a block at (bx, by, bz) overlap this car? (So you can't build inside a car.) */
function blockOverlapsCar(bx, by, bz, car) {
  const { halfWidth, axleOffset } = CAR_TUNING;
  const fx = -Math.sin(car.yaw) * axleOffset, fz = -Math.cos(car.yaw) * axleOffset;
  for (const side of [1, -1]) {
    const cx = car.x + fx * side, cz = car.z + fz * side;
    if (bx < cx + halfWidth && bx + 1 > cx - halfWidth &&
        bz < cz + halfWidth && bz + 1 > cz - halfWidth &&
        by < car.y + 1.4 && by + 1 > car.y) return true;
  }
  return false;
}
