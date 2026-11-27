'use strict';
/*
 * Chunk meshing: turns the blocks of one 16×32×16 chunk into a triangle list.
 *
 * Only faces next to air (or a cutout block) are emitted. Every vertex gets a baked
 * "shade" = directional light of the face × ambient occlusion of that corner, so the
 * shader needs no lighting maths.
 *
 * Vertex layout (6 floats, 24 bytes): x, y, z, u, v, shade.
 */

const WORLD_VERTEX_FLOATS = 6;

/**
 * The six faces of a unit cube. `corners` are listed counter-clockwise seen from outside
 * (front faces for back-face culling). `shade` is a fixed sun direction: top brightest,
 * bottom darkest. `tex` picks the top/bottom/side tile of the block.
 * Box drawing in batch.js uses the same table.
 */
const CUBE_FACES = [
  { normal: [1, 0, 0],  corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.86, tex: TEX_SIDE },
  { normal: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.72, tex: TEX_SIDE },
  { normal: [0, 1, 0],  corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1.0,  tex: TEX_TOP },
  { normal: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], shade: 0.52, tex: TEX_BOTTOM },
  { normal: [0, 0, 1],  corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.78, tex: TEX_SIDE },
  { normal: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.64, tex: TEX_SIDE },
];
const FACE_TOP = 2;
// The two axes that lie in each face's plane (used to find a corner's neighbours for AO).
for (const face of CUBE_FACES) {
  const axis = face.normal[0] ? 0 : face.normal[1] ? 1 : 2;
  face.tangentA = (axis + 1) % 3;
  face.tangentB = (axis + 2) % 3;
}

// Two ways to split a quad into triangles. We pick the one whose diagonal joins the two
// brighter corners, otherwise AO shows up as an ugly diagonal seam.
const QUAD_TRIANGLES = [0, 1, 2, 0, 2, 3];
const QUAD_TRIANGLES_FLIPPED = [0, 1, 3, 1, 2, 3];

const AO_BRIGHTNESS = [0.5, 0.67, 0.84, 1.0];  // indexed by AO level: 0 = most occluded
const CORNER_UV = [[0, 1], [1, 1], [1, 0], [0, 0]];
const UV_INSET = 0.0015;      // keep samples off the tile edge so neighbours never bleed in
const GLOWING_SHADE = 1.12;

let meshScratch = new Float32Array(1 << 18);
function ensureScratch(floats) {
  if (floats <= meshScratch.length) return;
  const bigger = new Float32Array(Math.max(floats, meshScratch.length * 2));
  bigger.set(meshScratch);
  meshScratch = bigger;
}

/** Does this block cast ambient occlusion? */
function isOccluder(x, y, z) {
  const id = getBlock(x, y, z);
  return id && !IS_CUTOUT[id] ? 1 : 0;
}

/** Ambient occlusion level 0..3 of a quad corner from its two side neighbours and the diagonal one. */
function cornerAO(side1, side2, diagonal) {
  if (side1 && side2) return 0;
  return 3 - (side1 + side2 + diagonal);
}

/** Should the road stripe run along x here? (Count road blocks within 2 on each axis.) */
function roadRunsAlongX(x, y, z) {
  let alongX = 0, alongZ = 0;
  for (let d = -2; d <= 2; d++) {
    if (!d) continue;
    if (getBlock(x + d, y, z) === BLOCK.ROAD) alongX++;
    if (getBlock(x, y, z + d) === BLOCK.ROAD) alongZ++;
  }
  return alongX > alongZ;
}

const cornerAOs = [0, 0, 0, 0];
const offsetA = [0, 0, 0], offsetB = [0, 0, 0];

/**
 * Builds the mesh of one chunk. Returns a view into a shared scratch buffer
 * (valid until the next call), which the caller uploads straight away.
 */
function buildChunkMesh(chunk) {
  const x0 = chunk.cx * CHUNK_SIZE, z0 = chunk.cz * CHUNK_SIZE;
  let n = 0;

  for (let y = 0; y < WORLD_HEIGHT; y++) {
    for (let z = z0; z < z0 + CHUNK_SIZE; z++) {
      for (let x = x0; x < x0 + CHUNK_SIZE; x++) {
        const id = world[blockIndex(x, y, z)];
        if (!id) continue;
        const textures = BLOCK_TEXTURES[id];

        for (let f = 0; f < 6; f++) {
          const face = CUBE_FACES[f];
          const nx = face.normal[0], ny = face.normal[1], nz = face.normal[2];

          // Hidden-face culling: skip faces against an opaque block, and between two glass blocks.
          const neighbour = getBlock(x + nx, y + ny, z + nz);
          if (neighbour) {
            if (!IS_CUTOUT[neighbour]) continue;
            if (neighbour === id && id === BLOCK.GLASS) continue;
          }

          ensureScratch(n + 6 * WORLD_VERTEX_FLOATS);
          const v = meshScratch;  // (ensureScratch may have replaced it)
          const tile = textures[face.tex];
          const uvRotation = id === BLOCK.ROAD && f === FACE_TOP && roadRunsAlongX(x, y, z) ? 1 : 0;

          // AO: look at the blocks touching each corner, in the layer just outside this face.
          const bx = x + nx, by = y + ny, bz = z + nz;
          for (let i = 0; i < 4; i++) {
            const corner = face.corners[i];
            offsetA[0] = offsetA[1] = offsetA[2] = 0;
            offsetB[0] = offsetB[1] = offsetB[2] = 0;
            offsetA[face.tangentA] = corner[face.tangentA] ? 1 : -1;
            offsetB[face.tangentB] = corner[face.tangentB] ? 1 : -1;
            const side1 = isOccluder(bx + offsetA[0], by + offsetA[1], bz + offsetA[2]);
            const side2 = isOccluder(bx + offsetB[0], by + offsetB[1], bz + offsetB[2]);
            const diagonal = isOccluder(bx + offsetA[0] + offsetB[0], by + offsetA[1] + offsetB[1], bz + offsetA[2] + offsetB[2]);
            cornerAOs[i] = cornerAO(side1, side2, diagonal);
          }

          const glowing = IS_GLOWING[id];
          const order = cornerAOs[0] + cornerAOs[2] < cornerAOs[1] + cornerAOs[3] ? QUAD_TRIANGLES_FLIPPED : QUAD_TRIANGLES;
          for (let k = 0; k < 6; k++) {
            const i = order[k];
            const corner = face.corners[i];
            const uv = CORNER_UV[(i + uvRotation) & 3];
            v[n++] = x + corner[0];
            v[n++] = y + corner[1];
            v[n++] = z + corner[2];
            v[n++] = (tile + (uv[0] ? 1 - UV_INSET : UV_INSET)) / ATLAS_TILES;
            v[n++] = uv[1] ? 1 - UV_INSET : UV_INSET;
            v[n++] = glowing ? GLOWING_SHADE : face.shade * AO_BRIGHTNESS[cornerAOs[i]];
          }
        }
      }
    }
  }
  return meshScratch.subarray(0, n);
}
