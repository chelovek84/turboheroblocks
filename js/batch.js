'use strict';
/*
 * Dynamic geometry. Everything that moves (cars, orbs, particles, clouds, TNT flashes,
 * hero beams) is rebuilt as coloured boxes into two vertex batches every frame:
 *   opaqueBatch – normal, depth-tested and lit by a fixed sun direction
 *   glowBatch   – additive "light" boxes, drawn last without writing depth
 *
 * Vertex layout (6 floats, 24 bytes): x, y, z, r, g, b.
 */

const COLOR_VERTEX_FLOATS = 6;

class Batch {
  constructor(maxVertices) {
    this.maxVertices = maxVertices;
    this.vertexCount = 0;
    this.data = new Float32Array(maxVertices * COLOR_VERTEX_FLOATS);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
  }
  clear() {
    this.vertexCount = 0;
  }
}

let opaqueBatch = null;  // created by initRenderer()
let glowBatch = null;

// ---------------------------------------------------------------------------
// Model transform: boxes are given in a local frame that is pitched (around x),
// then yawed (around y), then moved to (x, y, z).
// ---------------------------------------------------------------------------
const modelXform = { x: 0, y: 0, z: 0, cosYaw: 1, sinYaw: 0, cosPitch: 1, sinPitch: 0 };

function setTransform(x, y, z, yaw, pitch) {
  modelXform.x = x;
  modelXform.y = y;
  modelXform.z = z;
  modelXform.cosYaw = Math.cos(yaw || 0);
  modelXform.sinYaw = Math.sin(yaw || 0);
  modelXform.cosPitch = Math.cos(pitch || 0);
  modelXform.sinPitch = Math.sin(pitch || 0);
}

function resetTransform() {
  setTransform(0, 0, 0, 0, 0);
}

/** Rotates a local vector into `rotated` (no translation). */
const rotated = [0, 0, 0];
function rotate(lx, ly, lz) {
  const m = modelXform;
  const y1 = ly * m.cosPitch - lz * m.sinPitch;
  const z1 = ly * m.sinPitch + lz * m.cosPitch;
  rotated[0] = lx * m.cosYaw + z1 * m.sinYaw;
  rotated[1] = y1;
  rotated[2] = -lx * m.sinYaw + z1 * m.cosYaw;
}

// Fixed sun direction for shading boxes.
const SUN_LEN = Math.hypot(0.38, 0.84, 0.39);
const SUN_X = 0.38 / SUN_LEN, SUN_Y = 0.84 / SUN_LEN, SUN_Z = 0.39 / SUN_LEN;

/**
 * Adds a box from (x0, y0, z0) to (x1, y1, z1) in the current model transform.
 * Unless `flat` is set, each face is shaded by how much it faces the sun.
 * Silently does nothing when the batch is full.
 */
function pushBox(batch, x0, y0, z0, x1, y1, z1, color, flat) {
  if (batch.vertexCount + 36 > batch.maxVertices) return;
  const d = batch.data;
  let o = batch.vertexCount * COLOR_VERTEX_FLOATS;

  for (let f = 0; f < 6; f++) {
    const face = CUBE_FACES[f];
    let shade = 1;
    if (!flat) {
      rotate(face.normal[0], face.normal[1], face.normal[2]);
      shade = 0.58 + 0.42 * Math.max(0, rotated[0] * SUN_X + rotated[1] * SUN_Y + rotated[2] * SUN_Z);
    }
    const r = color[0] * shade, g = color[1] * shade, b = color[2] * shade;

    for (let k = 0; k < 6; k++) {
      const c = face.corners[QUAD_TRIANGLES[k]];
      rotate(c[0] ? x1 : x0, c[1] ? y1 : y0, c[2] ? z1 : z0);
      d[o++] = rotated[0] + modelXform.x;
      d[o++] = rotated[1] + modelXform.y;
      d[o++] = rotated[2] + modelXform.z;
      d[o++] = r;
      d[o++] = g;
      d[o++] = b;
    }
  }
  batch.vertexCount += 36;
}
