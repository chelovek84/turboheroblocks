'use strict';
/*
 * The voxel world: one byte per block, plus chunk bookkeeping and block queries.
 *
 * Memory layout: index = (y * WORLD_Z + z) * WORLD_X + x, so one horizontal layer
 * is contiguous. The world is regenerated from its seed on load; `edits` records every
 * block the player changed so that only those need to be saved.
 */

let world = new Uint8Array(WORLD_X * WORLD_Z * WORLD_HEIGHT);

/** Player changes since the world was generated: block index → block id. */
const edits = new Map();

/** CHUNKS_X × CHUNKS_Z chunks; the renderer rebuilds a chunk's mesh when `dirty` is set. */
const chunks = [];
function makeChunks() {
  for (let cz = 0; cz < CHUNKS_Z; cz++) {
    for (let cx = 0; cx < CHUNKS_X; cx++) {
      chunks.push({ cx, cz, buffer: null, vertexCount: 0, dirty: true });
    }
  }
}
makeChunks();

/**
 * Resizes the world for the next world type (sizes are multiples of CHUNK_SIZE). The old chunks'
 * GPU buffers are handed to the renderer through the 'chunksRetired' event.
 */
function setWorldSize(sizeX, sizeZ, height) {
  if (sizeX === WORLD_X && sizeZ === WORLD_Z && height === WORLD_HEIGHT) return;
  WORLD_X = sizeX;
  WORLD_Z = sizeZ;
  WORLD_HEIGHT = height;
  CHUNKS_X = sizeX / CHUNK_SIZE;
  CHUNKS_Z = sizeZ / CHUNK_SIZE;
  world = new Uint8Array(WORLD_X * WORLD_Z * WORLD_HEIGHT);
  events.emit('chunksRetired', chunks.splice(0));
  makeChunks();
}

function blockIndex(x, y, z) {
  return (y * WORLD_Z + z) * WORLD_X + x;
}

function isInsideWorld(x, y, z) {
  return x >= 0 && z >= 0 && x < WORLD_X && z < WORLD_Z && y >= 0 && y < WORLD_HEIGHT;
}

/** Block id at integer coordinates. Below the world is stone, outside it is air. */
function getBlock(x, y, z) {
  if (y < 0) return BLOCK.STONE;
  if (y >= WORLD_HEIGHT || x < 0 || z < 0 || x >= WORLD_X || z >= WORLD_Z) return BLOCK.AIR;
  return world[blockIndex(x, y, z)];
}

/** For collisions: the map edges and the floor are solid walls, the sky above is open. */
function isSolid(x, y, z) {
  if (x < 0 || z < 0 || x >= WORLD_X || z >= WORLD_Z || y < 0) return true;
  if (y >= WORLD_HEIGHT) return false;
  return world[blockIndex(x, y, z)] !== BLOCK.AIR;
}

/** Marks every chunk within 2 blocks of (x, z) for re-meshing (neighbours affect face culling and AO). */
function markChunksDirty(x, z) {
  const cx0 = Math.max(0, (x - 2) >> 4), cx1 = Math.min(CHUNKS_X - 1, (x + 2) >> 4);
  const cz0 = Math.max(0, (z - 2) >> 4), cz1 = Math.min(CHUNKS_Z - 1, (z + 2) >> 4);
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) chunks[cz * CHUNKS_X + cx].dirty = true;
  }
}

/** Changes a block during play: records it for saving and refreshes the affected chunks. */
function setBlock(x, y, z, id) {
  if (!isInsideWorld(x, y, z)) return;
  const i = blockIndex(x, y, z);
  if (world[i] === id) return;
  world[i] = id;
  edits.set(i, id);
  markChunksDirty(x, z);
}

/** Changes a block during world generation (not recorded as an edit). */
function setBlockRaw(x, y, z, id) {
  if (!isInsideWorld(x, y, z)) return;
  world[blockIndex(x, y, z)] = id;
}

/** Y of the first free space above the highest block in the column at (x, z). */
function surfaceY(x, z) {
  x = clamp(Math.floor(x), 0, WORLD_X - 1);
  z = clamp(Math.floor(z), 0, WORLD_Z - 1);
  for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
    if (world[blockIndex(x, y, z)]) return y + 1;
  }
  return 1;
}

/**
 * Walks a ray through the voxel grid (Amanatides & Woo) and returns the first non-air block:
 *   { x, y, z, nx, ny, nz, t, id }
 * where (nx, ny, nz) is the normal of the face that was hit and t the distance along the
 * ray (direction must be normalised for t to be in blocks). Returns null if nothing is hit
 * within maxDist.
 */
function raycast(ox, oy, oz, dx, dy, dz, maxDist) {
  const FAR = 1e30;
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  // Distance along the ray between two grid lines on each axis.
  const deltaX = dx !== 0 ? Math.abs(1 / dx) : FAR;
  const deltaY = dy !== 0 ? Math.abs(1 / dy) : FAR;
  const deltaZ = dz !== 0 ? Math.abs(1 / dz) : FAR;
  // Distance along the ray to the next grid line on each axis.
  let nextX = dx !== 0 ? (dx > 0 ? x + 1 - ox : ox - x) * deltaX : FAR;
  let nextY = dy !== 0 ? (dy > 0 ? y + 1 - oy : oy - y) * deltaY : FAR;
  let nextZ = dz !== 0 ? (dz > 0 ? z + 1 - oz : oz - z) * deltaZ : FAR;
  let t = 0, nx = 0, ny = 0, nz = 0;

  for (let i = 0; i < 600; i++) {
    const id = getBlock(x, y, z);
    if (id) return { x, y, z, nx, ny, nz, t, id };
    if (nextX < nextY && nextX < nextZ) {
      x += stepX; t = nextX; nextX += deltaX;
      nx = -stepX; ny = 0; nz = 0;
    } else if (nextY < nextZ) {
      y += stepY; t = nextY; nextY += deltaY;
      nx = 0; ny = -stepY; nz = 0;
    } else {
      z += stepZ; t = nextZ; nextZ += deltaZ;
      nx = 0; ny = 0; nz = -stepZ;
    }
    if (t > maxDist) return null;
  }
  return null;
}
