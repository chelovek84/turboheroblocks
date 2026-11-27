'use strict';
/*
 * WebGL 1 setup and the per-frame draw.
 *
 * Draw order each frame:
 *   1. world chunks (textured, alpha-tested), skipping far-away chunks and chunks behind the camera
 *   2. opaque entity batch (cars, orbs, particles, clouds)
 *   3. black outline around the targeted block
 *   4. glow batch, additive, without depth writes
 */

let gl = null;
let canvas = null;
let worldProgram = null;
let colorProgram = null;
let atlasTexture = null;
let outlineBuffer = null;

const projMatrix = new Float32Array(16);
const viewMatrix = new Float32Array(16);
const viewProjMatrix = new Float32Array(16);
let canvasWidth = 0, canvasHeight = 0;

/** Creates the GL context and all GPU resources. Returns false if WebGL is not available. */
function initRenderer(canvasElement) {
  canvas = canvasElement;
  const options = {
    antialias: false,
    alpha: false,
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  };
  gl = canvas.getContext('webgl', options) || canvas.getContext('experimental-webgl', options);
  if (!gl) return false;

  worldProgram = createProgram(WORLD_VERTEX_SHADER, WORLD_FRAGMENT_SHADER, ['aPos', 'aUV', 'aShade']);
  colorProgram = createProgram(COLOR_VERTEX_SHADER, COLOR_FRAGMENT_SHADER, ['aPos', 'aCol']);

  // Texture atlas: pixel-art look (NEAREST), no mipmaps, no wrapping.
  atlasTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasImage);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // Chunk buffers are created on first use (rebuildChunk) and freed when a world is resized.
  events.on('chunksRetired', old => { for (const chunk of old) if (chunk.buffer) gl.deleteBuffer(chunk.buffer); });

  opaqueBatch = new Batch(48000);
  glowBatch = new Batch(24000);
  outlineBuffer = createOutlineBuffer();
  return true;
}

function compileShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

/**
 * Links a program. Attributes get fixed locations 0, 1, 2… in the order given.
 * Returns { program, uniforms } where uniforms maps each uniform name to its location.
 */
function createProgram(vertexSource, fragmentSource, attributes) {
  const program = gl.createProgram();
  gl.attachShader(program, compileShader(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, fragmentSource));
  attributes.forEach((name, i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
}

/** The 12 edges of a unit cube as GL_LINES, in near-black. */
function createOutlineBuffer() {
  const EDGES = [
    [0, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 1], [1, 0, 1, 0, 0, 1], [0, 0, 1, 0, 0, 0],  // bottom
    [0, 1, 0, 1, 1, 0], [1, 1, 0, 1, 1, 1], [1, 1, 1, 0, 1, 1], [0, 1, 1, 0, 1, 0],  // top
    [0, 0, 0, 0, 1, 0], [1, 0, 0, 1, 1, 0], [1, 0, 1, 1, 1, 1], [0, 0, 1, 0, 1, 1],  // verticals
  ];
  const INK = [0.05, 0.05, 0.12];
  const vertices = [];
  for (const e of EDGES) vertices.push(e[0], e[1], e[2], ...INK, e[3], e[4], e[5], ...INK);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  return buffer;
}

function rebuildChunk(chunk) {
  if (!chunk.buffer) chunk.buffer = gl.createBuffer();
  const mesh = buildChunkMesh(chunk);
  gl.bindBuffer(gl.ARRAY_BUFFER, chunk.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
  chunk.vertexCount = mesh.length / WORLD_VERTEX_FLOATS;
  chunk.dirty = false;
}

/** Points attributes 0 (position) and 1 (colour) at a buffer in the colour vertex layout. */
function bindColorVertices(buffer) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
}

function drawBatch(batch) {
  if (!batch.vertexCount) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.data.subarray(0, batch.vertexCount * COLOR_VERTEX_FLOATS));
  bindColorVertices(batch.buffer);
  gl.drawArrays(gl.TRIANGLES, 0, batch.vertexCount);
}

/** Sky/fog colour and light of this frame (js/daynight.js), set at the start of render(). */
let frameSky = [0, 0, 0], frameLight = [1, 1, 1];

function setCommonUniforms(u) {
  gl.uniformMatrix4fv(u.uVP, false, viewProjMatrix);
  gl.uniform3f(u.uCam, camera.x, camera.y, camera.z);
  gl.uniform3f(u.uFog, frameSky[0], frameSky[1], frameSky[2]);
  gl.uniform2f(u.uFogR, worldTheme.fogNear || FOG_NEAR, worldTheme.fogFar || FOG_FAR);
  gl.uniform3f(u.uLight, frameLight[0], frameLight[1], frameLight[2]);
}

/** Keeps the drawing buffer the size of the canvas on screen (pixel ratio capped for speed). */
function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  if (w !== canvasWidth || h !== canvasHeight) {
    canvas.width = w;
    canvas.height = h;
    canvasWidth = w;
    canvasHeight = h;
  }
}

/** Should this chunk be drawn? Skips chunks past the fog and chunks well behind the camera. */
function isChunkVisible(chunk) {
  const vx = chunk.cx * CHUNK_SIZE + 8 - camera.x;
  const vy = 16 - camera.y;
  const vz = chunk.cz * CHUNK_SIZE + 8 - camera.z;
  if (Math.hypot(vx, vz) > (worldTheme.fogFar || FOG_FAR) + 24) return false;
  return vx * camera.fx + vy * camera.fy + vz * camera.fz >= -24;
}

function render() {
  resizeCanvas();
  for (const chunk of chunks) if (chunk.dirty) rebuildChunk(chunk);

  frameSky = skyColor();
  frameLight = dayLight();
  gl.viewport(0, 0, canvasWidth, canvasHeight);
  gl.clearColor(frameSky[0], frameSky[1], frameSky[2], 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.CULL_FACE);
  gl.cullFace(gl.BACK);
  gl.disable(gl.BLEND);
  gl.depthMask(true);

  perspective(projMatrix, camera.fov * Math.PI / 180, canvasWidth / canvasHeight, 0.08, 400);
  viewFrom(viewMatrix, camera.x, camera.y, camera.z, camera.fx, camera.fy, camera.fz);
  multiply(viewProjMatrix, projMatrix, viewMatrix);

  // 1. World chunks
  gl.useProgram(worldProgram.program);
  setCommonUniforms(worldProgram.uniforms);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
  gl.uniform1i(worldProgram.uniforms.uTex, 0);
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);
  gl.enableVertexAttribArray(2);
  for (const chunk of chunks) {
    if (!chunk.vertexCount || !isChunkVisible(chunk)) continue;
    gl.bindBuffer(gl.ARRAY_BUFFER, chunk.buffer);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);   // position
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);  // uv
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);  // shade
    gl.drawArrays(gl.TRIANGLES, 0, chunk.vertexCount);
  }
  gl.disableVertexAttribArray(2);

  // 2. Opaque entities
  buildEntityBatches();
  gl.useProgram(colorProgram.program);
  const u = colorProgram.uniforms;
  setCommonUniforms(u);
  gl.uniform4f(u.uXf, 0, 0, 0, 1);
  gl.uniform1f(u.uAlpha, 1);
  drawBatch(opaqueBatch);

  // 3. Outline of the targeted block, a hair bigger than the block so it isn't hidden
  gl.uniform3f(u.uLight, 1, 1, 1);  // the outline and the glow are never dimmed
  const target = game.target;
  if (target && !game.paused) {
    gl.uniform4f(u.uXf, target.x - 0.004, target.y - 0.004, target.z - 0.004, 1.008);
    bindColorVertices(outlineBuffer);
    gl.drawArrays(gl.LINES, 0, 24);
    gl.uniform4f(u.uXf, 0, 0, 0, 1);
  }

  // 4. Glow (additive light, order-independent)
  if (glowBatch.vertexCount) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    drawBatch(glowBatch);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
  }
}
