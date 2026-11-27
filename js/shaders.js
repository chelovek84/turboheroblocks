'use strict';
/*
 * GLSL ES 1.00 shaders (plain WebGL 1). Kept tiny on purpose: the target GPU is an
 * AMD Radeon HD 6670 on old drivers.
 */

const FRAGMENT_PRECISION = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

// ---------------------------------------------------------------------------
// World: textured blocks. Shade (sun direction × ambient occlusion) is baked into
// each vertex by the mesher. Transparent texels of glass and leaves are discarded.
// ---------------------------------------------------------------------------
const WORLD_VERTEX_SHADER = `
attribute vec3 aPos;
attribute vec2 aUV;
attribute float aShade;

uniform mat4 uVP;
uniform vec3 uCam;

varying vec2 vUV;
varying float vShade;
varying float vDist;

void main() {
  vUV = aUV;
  vShade = aShade;
  vDist = length(aPos - uCam);
  gl_Position = uVP * vec4(aPos, 1.0);
}
`;

const WORLD_FRAGMENT_SHADER = FRAGMENT_PRECISION + `
uniform sampler2D uTex;
uniform vec3 uFog;
uniform vec2 uFogR;   // fog start, fog end
uniform vec3 uLight;  // day/night light (js/daynight.js); white by day

varying vec2 vUV;
varying float vShade;
varying float vDist;

void main() {
  vec4 c = texture2D(uTex, vUV);
  if (c.a < 0.5) discard;
  float fog = smoothstep(uFogR.x, uFogR.y, vDist);
  vec3 light = mix(uLight, vec3(1.0), step(1.01, vShade));  // glowing blocks (shade 1.12) aren't dimmed
  gl_FragColor = vec4(mix(c.rgb * vShade * light, uFog, fog), 1.0);
}
`;

// ---------------------------------------------------------------------------
// Colour: untextured, vertex-coloured boxes (cars, orbs, particles, clouds, beams)
// and the target outline. uXf moves/scales the mesh: position * uXf.w + uXf.xyz.
// ---------------------------------------------------------------------------
const COLOR_VERTEX_SHADER = `
attribute vec3 aPos;
attribute vec3 aCol;

uniform mat4 uVP;
uniform vec3 uCam;
uniform vec4 uXf;

varying vec3 vCol;
varying float vDist;

void main() {
  vec3 p = aPos * uXf.w + uXf.xyz;
  vCol = aCol;
  vDist = length(p - uCam);
  gl_Position = uVP * vec4(p, 1.0);
}
`;

const COLOR_FRAGMENT_SHADER = FRAGMENT_PRECISION + `
uniform vec3 uFog;
uniform vec2 uFogR;
uniform float uAlpha;
uniform vec3 uLight;  // day/night light for solid entities; white for glow

varying vec3 vCol;
varying float vDist;

void main() {
  float fog = smoothstep(uFogR.x, uFogR.y, vDist);
  gl_FragColor = vec4(mix(vCol * uLight, uFog, fog), uAlpha);
}
`;
