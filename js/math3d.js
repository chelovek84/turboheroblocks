'use strict';
/* 4×4 matrices for the camera. All matrices are column-major Float32Array(16), as WebGL expects. */

/** Standard OpenGL perspective projection. fovY is in radians. */
function perspective(out, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
}

/**
 * View matrix for a camera at `eye` looking along the unit vector `forward`, with +y as "up".
 * (Like lookAt, but takes a direction instead of a target point.)
 */
function viewFrom(out, ex, ey, ez, fx, fy, fz) {
  // right = normalize(forward × up), which only has x and z parts
  let sx = -fz, sz = fx;
  const sLen = Math.hypot(sx, sz) || 1;
  sx /= sLen; sz /= sLen;
  // up = right × forward
  const ux = -sz * fy, uy = sz * fx - sx * fz, uz = sx * fy;

  out[0] = sx;  out[4] = 0;   out[8] = sz;   out[12] = -(sx * ex + sz * ez);
  out[1] = ux;  out[5] = uy;  out[9] = uz;   out[13] = -(ux * ex + uy * ey + uz * ez);
  out[2] = -fx; out[6] = -fy; out[10] = -fz; out[14] = fx * ex + fy * ey + fz * ez;
  out[3] = 0;   out[7] = 0;   out[11] = 0;   out[15] = 1;
}

/** out = a × b */
function multiply(out, a, b) {
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[row + 4 * k] * b[k + 4 * col];
      out[row + 4 * col] = sum;
    }
  }
}
