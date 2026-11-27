'use strict';
/* Small helpers: DOM lookup, maths, seeded random numbers and value noise. */

const $ = id => document.getElementById(id);

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Random number in [-range/2, range/2). */
const randSpread = range => (Math.random() - 0.5) * range;

/** Seeded PRNG (mulberry32). Returns a function that yields numbers in [0, 1). */
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic pseudo-random value in [0, 1) for an integer grid cell and a seed. */
function hash2(x, z, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth 2D value noise in [0, 1): hash2 at the grid corners, blended with smoothstep. */
function valueNoise(x, z, seed) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi, seed);
  const b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed);
  const d = hash2(xi + 1, zi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Unit vector pointing where `yaw` faces on the ground plane. Yaw 0 looks toward −z. */
function forwardOf(yaw) {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

/** Unit vector pointing to the right of `yaw` on the ground plane. */
function rightOf(yaw) {
  return { x: Math.cos(yaw), z: -Math.sin(yaw) };
}
