// realism.js - twelve switchable realism techniques for a three.js WebGLRenderer scene.
// Tested with three r188 (basic scene also on r170). No textures or models needed: every pattern is generated in code.
//
//   import { createRealism } from './realism.js';
//   const fx = createRealism({ renderer, scene, camera, sun, preset: 'golden' });
//   // in the loop, instead of renderer.render(scene, camera):
//   fx.render(dt);
//   fx.set('ao', false);  fx.all(true);  fx.setPreset('overcast');

import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export const TECHNIQUES = [
  ['noise', 'Procedural noise'],
  ['normal', 'Normal detail'],
  ['roughness', 'Roughness'],
  ['ao', 'Ambient occlusion'],
  ['sky', 'HDR sky light'],
  ['shadows', 'Soft shadows'],
  ['reflection', 'Planar reflection'],
  ['sss', 'Subsurface scattering'],
  ['particles', 'Particles'],
  ['volumetric', 'Volumetric light'],
  ['motionblur', 'Motion blur'],
  ['grade', 'Color grade'],
];

// All colours are linear-light multipliers. `elevation` is in degrees; azimuth stays where the sun already is.
export const PRESETS = {
  golden:   { elevation: 11, sun: [1.0, 0.58, 0.28], sunPower: 5.2, zenith: [0.10, 0.20, 0.42], horizon: [1.0, 0.56, 0.30], ground: [0.20, 0.13, 0.08], clouds: 0.55, skyPower: 0.95, haze: 0.0030, rays: 0.42, exposure: 0.84, shadowTint: [0.93, 0.98, 1.10], lightTint: [1.04, 1.0, 0.94], saturation: 1.04, contrast: 1.16 },
  noon:     { elevation: 58, sun: [1.0, 0.95, 0.86], sunPower: 4.6, zenith: [0.09, 0.24, 0.62], horizon: [0.55, 0.72, 0.92], ground: [0.22, 0.20, 0.16], clouds: 0.45, skyPower: 1.0, haze: 0.0016, rays: 0.15, exposure: 0.80, shadowTint: [0.95, 0.99, 1.07], lightTint: [1.03, 1.01, 0.97], saturation: 1.06, contrast: 1.06 },
  overcast: { elevation: 45, sun: [0.86, 0.92, 1.0], sunPower: 0.9, zenith: [0.42, 0.48, 0.56], horizon: [0.62, 0.67, 0.72], ground: [0.16, 0.16, 0.15], clouds: 1.0, skyPower: 1.15, haze: 0.0060, rays: 0.0, exposure: 0.95, shadowTint: [0.96, 1.0, 1.05], lightTint: [1.0, 1.0, 1.0], saturation: 0.88, contrast: 1.04 },
  dusk:     { elevation: 4, sun: [1.0, 0.36, 0.20], sunPower: 2.6, zenith: [0.05, 0.07, 0.20], horizon: [0.78, 0.32, 0.30], ground: [0.07, 0.06, 0.09], clouds: 0.5, skyPower: 0.8, haze: 0.0055, rays: 0.6, exposure: 1.15, shadowTint: [0.92, 0.96, 1.16], lightTint: [1.08, 0.98, 0.92], saturation: 1.05, contrast: 1.10 },
  winter:   { elevation: 13, sun: [1.0, 0.80, 0.60], sunPower: 3.6, zenith: [0.16, 0.30, 0.55], horizon: [0.80, 0.78, 0.80], ground: [0.45, 0.50, 0.58], clouds: 0.6, skyPower: 0.85, haze: 0.0040, rays: 0.4, exposure: 0.72, shadowTint: [0.92, 0.98, 1.12], lightTint: [1.04, 1.0, 0.95], saturation: 1.0, contrast: 1.08 },
  night:    { elevation: 34, sun: [0.55, 0.70, 1.0], sunPower: 0.55, zenith: [0.006, 0.010, 0.026], horizon: [0.022, 0.032, 0.060], ground: [0.004, 0.005, 0.008], clouds: 0.4, skyPower: 1.0, haze: 0.0035, rays: 0.0, exposure: 1.25, shadowTint: [0.90, 0.97, 1.16], lightTint: [1.03, 1.0, 0.95], saturation: 0.92, contrast: 1.06 },
};

/** Objects on this layer are left out of water reflections (grass, dust): camera.layers.enable(NO_REFLECT). */
export const NO_REFLECT = 1;

const QUALITY = {
  low:    { pixelRatio: 1,   shadow: 1024, reflection: 0.35, ao: 8,  rays: 16, blur: 7,  samples: 0 },
  medium: { pixelRatio: 1.5, shadow: 2048, reflection: 0.5,  ao: 12, rays: 28, blur: 12,  samples: 4 },
  high:   { pixelRatio: 2,   shadow: 4096, reflection: 0.75, ao: 18, rays: 44, blur: 18, samples: 4 },
};

/* ---------- noise helpers (also exported: use fbm2 to displace terrain) ---------- */

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const PERM = (() => { const r = mulberry(7), p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; } return Uint8Array.from([...p, ...p]); })();
const grad = (h, x, y) => { const a = (h / 256) * Math.PI * 2; return Math.cos(a) * x + Math.sin(a) * y; };
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const mod = (a, n) => ((a % n) + n) % n;

/** Gradient noise, about -1..1. `period` makes it tile. */
export function noise2(x, y, period = 256) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const x0 = mod(xi, period) & 255, x1 = mod(xi + 1, period) & 255, y0 = mod(yi, period) & 255, y1 = mod(yi + 1, period) & 255;
  const u = fade(xf), v = fade(yf);
  const a = grad(PERM[PERM[x0] + y0], xf, yf), b = grad(PERM[PERM[x1] + y0], xf - 1, yf);
  const c = grad(PERM[PERM[x0] + y1], xf, yf - 1), d = grad(PERM[PERM[x1] + y1], xf - 1, yf - 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.5;
}
/** Layered noise for terrain: height = fbm2(x * 0.02, z * 0.02) * 6 */
export function fbm2(x, y, octaves = 5, period = 256) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < octaves; i++) { s += a * noise2(x * f + i * 17, y * f + i * 31, period); f *= 2; a *= 0.5; }
  return s;
}

// One tiling texture drives noise, normals and roughness: RG = slope, B = height, A = broad patches.
function makeDetailTexture(size = 512) {
  const h = new Float32Array(size * size), broad = new Float32Array(size * size);
  const oct = (x, y, base, n) => { let s = 0, a = 0.5, f = base; for (let i = 0; i < n; i++) { s += a * noise2(x * f, y * f, f); f *= 2; a *= 0.55; } return s; };
  // pebbles: rounded grains of mixed size, scattered on a wrapping grid. This is what makes dirt and tarmac read as gritty.
  const cells = 30, r = mulberry(11), peb = [...Array(cells * cells)].map(() => [r(), r(), r() < 0.72 ? 0.28 + r() * 0.42 : 0, 0.5 + r() * 0.5]);
  const pebble = (u, v) => { const cx = Math.floor(u * cells), cy = Math.floor(v * cells); let m = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const p = peb[mod(cy + j, cells) * cells + mod(cx + i, cells)]; if (!p[2]) continue; const dx = u * cells - (cx + i + p[0]), dy = v * cells - (cy + j + p[1]), d = (dx * dx + dy * dy) / (p[2] * p[2]); if (d < 1) m = Math.max(m, Math.sqrt(1 - d) * p[2] * p[3]); }
    return m; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    h[y * size + x] = oct(x / size, y / size, 8, 5) + pebble(x / size, y / size) * 0.85 - 0.18;
    broad[y * size + x] = oct(x / size + 0.37, y / size + 0.61, 3, 4);
  }
  const data = new Uint8Array(size * size * 4), at = (x, y) => h[mod(y, size) * size + mod(x, size)];
  const byte = v => Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255)));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    data[i] = byte((at(x + 1, y) - at(x - 1, y)) * 5);
    data[i + 1] = byte((at(x, y + 1) - at(x, y - 1)) * 5);
    data[i + 2] = byte(h[y * size + x] * 1.5);
    data[i + 3] = byte(broad[y * size + x] * 1.7);
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/* ---------- GLSL ---------- */

const FS_VERT = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const IGN = /* glsl */`float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

const SKY_FRAG = /* glsl */`
uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uGround; uniform float uClouds, uPower, uDisc, uTime;
uniform sampler2D tDetail; varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0), mu = max(dot(d, uSunDir), 0.0);
  float sunside = pow(mu * 0.5 + 0.5, 2.0);
  vec3 hor = mix(uHorizon * vec3(0.55, 0.68, 0.95), uHorizon, sunside);
  vec3 c = mix(hor, uZenith, 1.0 - pow(1.0 - up, 3.2));
  // clouds on a flat layer, stretched toward the horizon
  vec2 p = d.xz / (up + 0.16);
  float n = texture2D(tDetail, p * 0.045 + uTime * 0.0004).a * 0.6 + texture2D(tDetail, p * 0.13 + 0.3).a * 0.28 + texture2D(tDetail, p * 0.31).b * 0.14;
  float cov = smoothstep(0.62 - uClouds * 0.22, 0.80 - uClouds * 0.12, n) * smoothstep(0.015, 0.16, up);
  vec3 lit = mix(uZenith * 0.9 + uHorizon * 0.45, uHorizon * 0.8 + uSunColor * 0.75, clamp(pow(mu, 3.0) * 0.8 + 0.28, 0.0, 1.0));
  c = mix(c, lit * mix(1.0, 0.72, n), cov * 0.8);
  c += uSunColor * (pow(mu, 9.0) * 0.28 + pow(mu, 90.0) * 0.8);
  c += uSunColor * smoothstep(0.99965, 0.99992, mu) * 40.0 * uDisc * (1.0 - cov * 0.6);
  c = mix(uGround, c, smoothstep(-0.06, 0.01, d.y));
  gl_FragColor = vec4(c * uPower, 1.0);
}`;

const WATER_VERT = /* glsl */`
uniform mat4 textureMatrix; varying vec4 vUvP; varying vec3 vW;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){ vUvP = textureMatrix * vec4(position, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
#include <logdepthbuf_vertex>
}`;
const WATER_FRAG = /* glsl */`
uniform vec3 color, uSunDir, uSunColor; uniform sampler2D tDiffuse, tDetail; uniform float uTime, uRipple; varying vec4 vUvP; varying vec3 vW;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  vec2 a = texture2D(tDetail, vW.xz * 0.055 + vec2(uTime * 0.012, uTime * 0.007)).rg - 0.5;
  vec2 b = texture2D(tDetail, vW.xz * 0.021 - vec2(uTime * 0.006, uTime * 0.009)).rg - 0.5;
  vec3 toEye = cameraPosition - vW; float dist = length(toEye); vec3 V = toEye / dist;
  vec2 s = (a + b) * uRipple / (1.0 + dist * 0.012);
  vec3 N = normalize(vec3(s.x, 1.0, s.y));
  vec4 uvp = vUvP; uvp.xy += s * 0.16 * uvp.w;
  vec3 refl = texture2DProj(tDiffuse, uvp).rgb;
  float f = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  f = clamp(f * 1.15 + 0.05, 0.0, 1.0);
  vec3 H = normalize(V + uSunDir);
  float spec = pow(max(dot(N, H), 0.0), 420.0) * 7.0;
  gl_FragColor = vec4(mix(color, refl, f) + uSunColor * spec, 1.0);
}`;

const AO_FRAG = /* glsl */`
uniform sampler2D tDepth; uniform mat4 uInvProj; uniform vec2 uRes; uniform float uRadius, uProjY; varying vec2 vUv;
${IGN}
vec3 pos(vec2 uv){ vec4 p = uInvProj * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
void main(){
  float d = texture2D(tDepth, vUv).r;
  if (d >= 1.0) { gl_FragColor = vec4(1.0); return; }
  vec3 P = pos(vUv); vec2 e = 1.0 / uRes;
  vec3 r = pos(vUv + vec2(e.x, 0.0)) - P, l = P - pos(vUv - vec2(e.x, 0.0)), t = pos(vUv + vec2(0.0, e.y)) - P, b = P - pos(vUv - vec2(0.0, e.y));
  vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float rad = min(uRadius * uProjY / -P.z * 0.5, 0.18);
  // 16 rotations in a 4x4 tile, which the 4x4 blur then averages out exactly
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0); float a0 = mod(cell.x * 5.0 + cell.y * 9.0 + cell.x * cell.y * 2.0, 16.0) / 16.0 * 6.2831853, occ = 0.0;
  for (int i = 0; i < AO_SAMPLES; i++) {
    float k = (float(i) + 0.5) / float(AO_SAMPLES), a = a0 + float(i) * 2.3999632;
    vec2 q = vUv + vec2(cos(a) * uRes.y / uRes.x, sin(a)) * rad * k;
    vec3 v = pos(q) - P; float vv = dot(v, v), vn = dot(v, N);
    occ += max(vn - 0.012 - 0.0016 * -P.z, 0.0) / (vv + 0.04 * uRadius * uRadius) * smoothstep(1.0, 0.35, sqrt(vv) / (uRadius * 1.4));
  }
  float ao = clamp(1.0 - occ * uRadius * 1.5 / float(AO_SAMPLES), 0.0, 1.0);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(90.0, 160.0, -P.z / uRadius)), 0.0, 0.0, 1.0);
}`;

const AO_BLUR_FRAG = /* glsl */`
uniform sampler2D tAO, tDepth; uniform vec2 uRes; uniform float uNear, uFar; varying vec2 vUv;
float lin(vec2 uv){ float z = texture2D(tDepth, uv).r * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
void main(){
  float c = lin(vUv), s = 0.0, w = 0.0;
  for (int y = -2; y <= 1; y++) for (int x = -2; x <= 1; x++) {
    vec2 q = vUv + vec2(float(x), float(y)) / uRes; float k = max(0.0, 1.0 - abs(lin(q) - c) / (0.04 * c + 0.05)) + 1e-4;
    s += texture2D(tAO, q).r * k; w += k;
  }
  gl_FragColor = vec4(s / w, 0.0, 0.0, 1.0);
}`;

const COMP_FRAG = /* glsl */`
uniform sampler2D tColor, tDepth, tAO; uniform mat4 uInvViewProj; uniform vec3 uCam, uSunDir, uSunColor, uHaze; uniform vec2 uSunUv;
uniform float uAO, uVol, uDensity, uRays, uSunFront, uGroundY, uUnit; varying vec2 vUv;
${IGN}
void main(){
  vec3 c = texture2D(tColor, vUv).rgb; float d = texture2D(tDepth, vUv).r; bool sky = d >= 1.0;
  if (!sky) {
    // occlusion fades on very bright pixels, which are lit directly
    float ao = mix(1.0, texture2D(tAO, vUv).r, uAO);
    c *= mix(ao, 1.0, clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.16, 0.0, 0.5));
  }
  if (uVol > 0.0) {
    vec4 h = uInvViewProj * vec4(vec3(vUv, d) * 2.0 - 1.0, 1.0); vec3 W = h.xyz / h.w, V = W - uCam; float L = length(V); V /= L;
    float mu = max(dot(V, uSunDir), 0.0);
    if (!sky) {
      float low = exp(-max(mix(uCam.y, W.y, 0.5) - uGroundY, 0.0) / (28.0 * uUnit));
      float f = 1.0 - exp(-L / uUnit * uDensity * (0.35 + low));
      c = mix(c, uHaze * 0.72 + uSunColor * pow(mu, 6.0) * 0.45, f * uVol);
    }
    if (uSunFront > 0.0 && uRays > 0.0) {
      vec2 stepv = (uSunUv - vUv) / float(RAY_SAMPLES); vec2 q = vUv + stepv * ign(gl_FragCoord.xy); float acc = 0.0, k = 1.0;
      for (int i = 0; i < RAY_SAMPLES; i++) {
        vec2 s = clamp(q, 0.001, 0.999); acc += step(1.0, texture2D(tDepth, s).r) * k; k *= 0.965; q += stepv;
      }
      float near = exp(-length((uSunUv - vUv) * vec2(1.4, 1.0)) * 2.1);
      c += uSunColor * (acc / float(RAY_SAMPLES)) * near * uRays * uSunFront * uVol;
    }
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
uniform sampler2D tColor, tDepth; uniform mat4 uInvViewProj, uPrevViewProj, uFocusInv, uFocusPrev; uniform vec3 uFocusHalf; uniform float uShutter; varying vec2 vUv;
${IGN}
void main(){
  vec4 h = uInvViewProj * vec4(vec3(vUv, texture2D(tDepth, vUv).r) * 2.0 - 1.0, 1.0); vec4 W = vec4(h.xyz / h.w, 1.0);
  // the followed object moves with the camera, so it is reprojected with its own motion and stays sharp
  vec3 lp = abs((uFocusInv * W).xyz);
  if (all(lessThan(lp, uFocusHalf))) W = uFocusPrev * (uFocusInv * W);
  vec4 pc = uPrevViewProj * W; vec2 v = pc.w > 0.0 ? (vUv - (pc.xy / pc.w * 0.5 + 0.5)) * uShutter : vec2(0.0);
  float m = length(v); if (m > 0.05) v *= 0.05 / m;
  if (m < 0.0005) { gl_FragColor = texture2D(tColor, vUv); return; }
  float j = ign(gl_FragCoord.xy) - 0.5; vec3 s = vec3(0.0);
  for (int i = 0; i < BLUR_SAMPLES; i++) s += min(texture2D(tColor, clamp(vUv + v * ((float(i) + 0.5 + j) / float(BLUR_SAMPLES) - 0.5), 0.0, 1.0)).rgb, vec3(12.0));
  gl_FragColor = vec4(s / float(BLUR_SAMPLES), 1.0);
}`;

// soft glow around very bright pixels, a camera-lens effect that belongs to the grade
const BLOOM_FRAG = /* glsl */`
uniform sampler2D tColor; uniform vec2 uStep; uniform float uCut; varying vec2 vUv;
void main(){
  vec3 s = vec3(0.0); float w = 0.0;
  for (int i = -6; i <= 6; i++) {
    float k = exp(-float(i * i) / 14.0); vec3 c = min(texture2D(tColor, clamp(vUv + uStep * float(i), 0.001, 0.999)).rgb, vec3(24.0));
    if (uCut > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uCut, uCut * 2.4, l); }
    s += c * k; w += k;
  }
  gl_FragColor = vec4(s / w, 1.0);
}`;

const GRADE_FRAG = /* glsl */`
uniform sampler2D tBloom; uniform float uBloom; uniform sampler2D tColor; uniform float uGrade, uExposure, uContrast, uSat, uTime; uniform vec3 uShadowTint, uLightTint; varying vec2 vUv;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  if (uGrade > 0.5) {
    c = aces((c + texture2D(tBloom, vUv).rgb * uBloom) * uExposure);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c *= mix(uShadowTint, uLightTint, smoothstep(0.02, 0.6, l));
    c = mix(vec3(l), c, uSat);
    c = pow(max(c, 0.0), vec3(1.0 / 2.2)); c = clamp((c - 0.46) * uContrast + 0.46, 0.0, 1.0); c = pow(c, vec3(2.2));
    vec2 q = vUv - 0.5; c *= 1.0 - dot(q, q) * 0.62;
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  #include <colorspace_fragment>
  if (uGrade > 0.5) gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) * 0.022;
}`;

/* ---------- material patch: noise, normal, roughness, subsurface ---------- */

const PATTERN_GLSL = /* glsl */`
uniform sampler2D tDetail; uniform float rNoise, rNormal, rRough, rSSS, rUnit; uniform vec3 rSunDir, rSunColor; uniform vec4 rAmt; uniform float rScale;
varying vec3 vRPos, vRNorm, vRWorld;
vec3 rW; vec4 rFine, rMid; vec3 rSlope;
vec3 rSlopeOf(vec4 x, vec4 y, vec4 z){ vec2 a = x.rg - 0.5, b = y.rg - 0.5, c = z.rg - 0.5; return rW.x * vec3(0.0, a.y, a.x) + rW.y * vec3(b.x, 0.0, b.y) + rW.z * vec3(c.x, c.y, 0.0); }
void rSample(){
  rW = pow(abs(normalize(vRNorm)), vec3(4.0)); rW /= rW.x + rW.y + rW.z;
  vec3 p = vRPos / rUnit * rScale;
  vec4 fx = texture2D(tDetail, p.zy * 0.42), fy = texture2D(tDetail, p.xz * 0.42), fz = texture2D(tDetail, p.xy * 0.42);
  vec4 mx = texture2D(tDetail, p.zy * 0.047 + 0.31), my = texture2D(tDetail, p.xz * 0.047 + 0.31), mz = texture2D(tDetail, p.xy * 0.047 + 0.31);
  rFine = fx * rW.x + fy * rW.y + fz * rW.z; rMid = mx * rW.x + my * rW.y + mz * rW.z;
  rSlope = rSlopeOf(fx, fy, fz) + 0.7 * rSlopeOf(mx, my, mz);
}`;

export function createRealism(opts) {
  const { renderer, scene, camera, sun } = opts;
  if (!renderer || !scene || !camera || !sun || !sun.isDirectionalLight) throw new Error('createRealism needs { renderer, scene, camera, sun } and sun must be a DirectionalLight');
  const unit = opts.unit ?? 1;               // how many scene units make one metre
  const q = QUALITY[opts.quality || 'medium'];
  const on = Object.fromEntries(TECHNIQUES.map(([k]) => [k, true]));
  const detail = makeDetailTexture();
  const maxPR = Math.min(q.pixelRatio, globalThis.devicePixelRatio || 1);
  renderer.setPixelRatio(maxPR);
  renderer.toneMapping = THREE.NoToneMapping;   // the grade pass does it, once
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  let P = PRESETS[opts.preset || 'golden'];
  const sunDir = new THREE.Vector3(), sunCol = new THREE.Color(), target = opts.shadowTarget || null;
  const baseSun = { color: sun.color.clone(), intensity: sun.intensity };
  const lampBase = []; scene.traverse(o => { if (o.isAmbientLight || o.isHemisphereLight) lampBase.push([o, o.intensity]); });
  const baseBackground = scene.background, baseFog = scene.fog;

  /* sky dome + image-based light */
  const skyU = { uSunDir: { value: sunDir }, uSunColor: { value: sunCol }, uZenith: { value: new THREE.Vector3() }, uHorizon: { value: new THREE.Vector3() }, uGround: { value: new THREE.Vector3() }, uClouds: { value: 0 }, uPower: { value: 1 }, uDisc: { value: 1 }, uTime: { value: 0 }, tDetail: { value: detail } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    name: 'RealismSky', side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: skyU, fragmentShader: SKY_FRAG,
    // pinned to the far plane, so depth == 1 marks sky in the post passes
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 10.0, 1.0); gl_Position = p.xyww; }`,
  }));
  sky.frustumCulled = false; sky.renderOrder = -1000; sky.name = 'realism-sky'; scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(sky.geometry, new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { ...skyU, uDisc: { value: 0 } }, fragmentShader: SKY_FRAG, vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 10.0, 1.0); }` }));
  envSky.frustumCulled = false; envScene.add(envSky);
  let envRT = null, customHDRI = null;
  const sphere = new THREE.Spherical();

  function lightFromPreset() {
    const off = sun.position.clone().sub(sun.target.position), dist = off.length() || 100 * unit;
    sphere.setFromVector3(off); sphere.phi = THREE.MathUtils.degToRad(90 - P.elevation);
    sunDir.setFromSpherical(sphere.set(1, sphere.phi, sphere.theta)).normalize();
    sun.position.copy(sun.target.position).addScaledVector(sunDir, dist);
    sunCol.setRGB(...P.sun);
    skyU.uZenith.value.set(...P.zenith); skyU.uHorizon.value.set(...P.horizon); skyU.uGround.value.set(...P.ground);
    skyU.uClouds.value = P.clouds; skyU.uPower.value = P.skyPower;
    envRT?.dispose(); envRT = pmrem.fromScene(envScene, 0.02, 0.1, 100);
  }

  /* shadows */
  const extent = (opts.shadowExtent ?? 40) * unit;
  sun.shadow.mapSize.set(q.shadow, q.shadow);
  Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent });
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = Math.max(0.06 * unit, extent * 2 / q.shadow * 2.2); sun.shadow.radius = 3.2;
  if (!sun.target.parent) scene.add(sun.target);

  /* materials */
  const sharedU = { tDetail: { value: detail }, rNoise: { value: 1 }, rNormal: { value: 1 }, rRough: { value: 1 }, rSSS: { value: 1 }, rUnit: { value: unit }, rSunDir: { value: sunDir }, rSunColor: { value: new THREE.Color() } };
  const patched = new WeakSet();
  function patch(material) {
    if (patched.has(material) || !material.isMeshStandardMaterial || material.userData.realism === false) return;
    patched.add(material);
    const o = material.userData.realism || {};
    // noise: colour variation, normal: bump depth, roughness: gloss variation, translucency: light through leaves/skin/wax
    const own = { rAmt: { value: new THREE.Vector4(o.noise ?? 0.5, o.normal ?? 0.5, o.roughness ?? 0.35, o.translucency ?? 0) }, rScale: { value: o.scale ?? 1 } };
    const local = o.space === 'object';      // moving things: pattern sticks to the object, not the world
    const leafy = (o.translucency ?? 0) > 0 && !material.flatShading; // leaves use their soft, rounded normals on both sides
    const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey();
    material.onBeforeCompile = (sh, r) => {
      prev?.call(material, sh, r);
      Object.assign(sh.uniforms, sharedU, own);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRPos, vRNorm, vRWorld;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 rp = vec4(transformed, 1.0); vec3 rn = objectNormal;
          #ifdef USE_BATCHING
            rp = batchingMatrix * rp; rn = mat3(batchingMatrix) * rn;
          #endif
          #ifdef USE_INSTANCING
            rp = instanceMatrix * rp; rn = mat3(instanceMatrix) * rn;
          #endif
          vRWorld = (modelMatrix * rp).xyz;
          ${local ? 'vRPos = rp.xyz * length(modelMatrix[0].xyz); vRNorm = rn;' : 'vRPos = vRWorld; vRNorm = mat3(modelMatrix) * rn;'}`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${PATTERN_GLSL}\n${local ? 'uniform mat3 normalMatrix;' : ''}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          rSample();
          float rVar = (rMid.a - 0.5) * 1.5 + (rMid.b - 0.5) * 0.6 + (rFine.b - 0.5) * 0.7;
          diffuseColor.rgb *= mix(vec3(1.0), clamp(1.0 + rVar * vec3(1.0, 1.06, 1.16), 0.25, 1.8), rNoise * rAmt.x);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(0.95, clamp(roughnessFactor + ((rFine.b - 0.5) * 0.8 + (rMid.a - 0.5) * 1.1) * rAmt.z, 0.04, 1.0), rRough);`)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= rRough;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          ${leafy ? 'normal = normalize(vNormal);' : ''}
          vec3 rG = ${local ? 'normalMatrix * rSlope' : '(viewMatrix * vec4(rSlope, 0.0)).xyz'};
          float rFade = 1.0 / (1.0 + length(vViewPosition) / rUnit * 0.02);
          normal = normalize(normal - (rG - dot(rG, normal) * normal) * rAmt.y * rNormal * rFade * 1.6);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          if (rAmt.w > 0.0) {
            vec3 rV = normalize(cameraPosition - vRWorld), rN = inverseTransformDirection(normal, viewMatrix);
            float rBack = pow(saturate(dot(rV, -normalize(rSunDir + rN * 0.25))), 3.0) * 1.3 + 0.3 * saturate(-dot(rN, rSunDir)) + 0.1;
            #ifdef USE_COLOR_ALPHA
              rBack *= vColor.a;   // colour alpha marks what light can pass through (1 leaf, 0 bark)
            #endif
            reflectedLight.directDiffuse += diffuseColor.rgb * mix(vec3(1.0), vec3(1.10, 1.05, 0.62), saturate((diffuseColor.g - diffuseColor.b) * 6.0)) * rSunColor * rBack * rAmt.w * rSSS * 0.30;
          }`);
    };
    material.customProgramCacheKey = () => prevKey + '|realism-' + (local ? 'o' : 'w') + (leafy ? 'l' : '');
    material.needsUpdate = true;
  }
  /** Meshes added after createRealism() are not treated until you call patchScene(), or patch(material) once per shared material. */
  function patchScene(root = scene) { root.traverse(o => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(patch); }); }

  /* water */
  const waters = [], size = renderer.getSize(new THREE.Vector2());
  /** Swap a flat, upward-facing mesh (local +Z up, like a rotated PlaneGeometry) for real planar reflection. */
  function addWater(mesh, { color = 0x0b2a2c, ripple = 0.55 } = {}) {
    const m = new Reflector(mesh.geometry, { textureWidth: Math.round(size.x * maxPR * q.reflection), textureHeight: Math.round(size.y * maxPR * q.reflection), clipBias: 0.003, color,
      shader: { name: 'RealismWater', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uSunDir: { value: null }, uSunColor: { value: null }, tDetail: { value: null }, uTime: { value: 0 }, uRipple: { value: ripple } }, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG } });
    const u = m.material.uniforms; u.uSunDir.value = sunDir; u.uSunColor.value = sharedU.rSunColor.value; u.tDetail.value = detail;
    m.position.copy(mesh.position); m.quaternion.copy(mesh.quaternion); m.scale.copy(mesh.scale); m.name = 'realism-water';
    m.getReflectionCamera(camera).layers.set(0);
    mesh.parent.add(m); waters.push({ flat: mesh, mirror: m }); sync(); return m;
  }

  /* particles: floating motes around the camera, plus an emitter for dust, spray, snow or smoke */
  const particles = new THREE.Group(); particles.name = 'realism-particles'; scene.add(particles);
  const PO = { count: 700, box: 26, size: 0.035, color: 0xffe2b8, wind: [0.35, 0.05, 0.2], opacity: 0.7, ...(opts.particles || {}) };
  const partU = { uTime: skyU.uTime, uSunDir: { value: sunDir }, uSunColor: sharedU.rSunColor, uScale: { value: 1 } };
  const PART_FRAG = `uniform vec3 uColor, uSunDir, uSunColor; uniform float uOpacity, uSoft; varying float vA; varying vec3 vW;
    void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0) discard; float a = pow(1.0 - r, uSoft) * vA * uOpacity;
      float g = pow(max(dot(normalize(vW - cameraPosition), uSunDir), 0.0), 5.0); gl_FragColor = vec4(uColor * (0.32 + uSunColor * (0.10 + g * 0.55)), a); }`;
  {
    const g = new THREE.BufferGeometry(), r = mulberry(3), a = new Float32Array(PO.count * 3), s = new Float32Array(PO.count);
    for (let i = 0; i < PO.count; i++) { a[i * 3] = r() * PO.box; a[i * 3 + 1] = r() * PO.box; a[i * 3 + 2] = r() * PO.box; s[i] = 0.4 + r() * 1.2; }
    g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
    const motes = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: { ...partU, uColor: { value: new THREE.Color(PO.color) }, uOpacity: { value: PO.opacity }, uSoft: { value: 1.2 }, uBox: { value: PO.box * unit }, uSize: { value: PO.size * unit }, uWind: { value: new THREE.Vector3(...PO.wind).multiplyScalar(unit) } },
      vertexShader: `uniform float uTime, uBox, uSize, uScale; uniform vec3 uWind; attribute float aSize; varying float vA; varying vec3 vW;
        void main(){ vec3 p = position * ${unit.toFixed(5)} + uWind * uTime + sin(uTime * 0.4 + position.yzx * 3.0) * 0.25 * ${unit.toFixed(5)};
          p = mod(p - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5; vW = p + cameraPosition; vec4 v = viewMatrix * vec4(vW, 1.0);
          float d = length(p) / (uBox * 0.5); vA = smoothstep(1.0, 0.6, d) * smoothstep(0.02, 0.12, d);
          gl_Position = projectionMatrix * v; gl_PointSize = clamp(uSize * aSize * uScale / -v.z, 1.0, 14.0); }`, fragmentShader: PART_FRAG }));
    motes.frustumCulled = false; particles.add(motes);
  }
  const N = opts.emitterCount ?? 500, em = { i: 0, pos: new Float32Array(N * 3), vel: new Float32Array(N * 3), born: new Float32Array(N).fill(-1e3), life: new Float32Array(N).fill(1), size: new Float32Array(N) };
  const emG = new THREE.BufferGeometry();
  emG.setAttribute('position', new THREE.BufferAttribute(em.pos, 3)); emG.setAttribute('aVel', new THREE.BufferAttribute(em.vel, 3));
  emG.setAttribute('aBorn', new THREE.BufferAttribute(em.born, 1)); emG.setAttribute('aLife', new THREE.BufferAttribute(em.life, 1)); emG.setAttribute('aSize', new THREE.BufferAttribute(em.size, 1));
  const emM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...partU, uColor: { value: new THREE.Color(opts.emitterColor ?? 0xb98a63) }, uOpacity: { value: opts.emitterOpacity ?? 0.16 }, uSoft: { value: 1.6 } },
    vertexShader: `uniform float uTime, uScale; attribute vec3 aVel; attribute float aBorn, aLife, aSize; varying float vA; varying vec3 vW;
      void main(){ float t = uTime - aBorn, k = t / aLife; if (k < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
        vW = position + aVel * (1.0 - exp(-t * 1.6)) / 1.6; vec4 v = viewMatrix * vec4(vW, 1.0); vA = smoothstep(0.0, 0.08, k) * (1.0 - k) * (1.0 - k);
        gl_Position = projectionMatrix * v; gl_PointSize = min(aSize * (0.5 + 2.4 * sqrt(k)) * uScale / -v.z, 420.0); }`, fragmentShader: PART_FRAG });
  const emitterPts = new THREE.Points(emG, emM); emitterPts.frustumCulled = false; particles.add(emitterPts);
  /** One puff. position and velocity are Vector3 in scene units, size in scene units, life in seconds. */
  function emit(position, velocity, sizeU = 0.6 * unit, life = 1.6) {
    const i = em.i; em.i = (i + 1) % N; position.toArray(em.pos, i * 3); velocity.toArray(em.vel, i * 3);
    em.born[i] = skyU.uTime.value; em.life[i] = life; em.size[i] = sizeU;
    for (const k in emG.attributes) emG.attributes[k].needsUpdate = true;
  }

  /* post chain */
  const rt = (depth, samples = 0) => { const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples }); if (depth) { t.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); } return t; };
  const rtScene = rt(true, q.samples), rtAO = rt(false), rtAO2 = rt(false), rtA = rt(false), rtB = rt(false), rtG1 = rt(false), rtG2 = rt(false);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quad.frustumCulled = false; quadScene.add(quad);
  const pass = (fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });
  const u = v => ({ value: v }), invVP = new THREE.Matrix4(), VP = new THREE.Matrix4(), prevVP = new THREE.Matrix4(), aoRes = new THREE.Vector2();
  const mAO = pass(AO_FRAG, { tDepth: u(rtScene.depthTexture), uInvProj: u(camera.projectionMatrixInverse), uRes: u(aoRes), uRadius: u((opts.aoRadius ?? 0.9) * unit), uProjY: u(1) }, { AO_SAMPLES: q.ao });
  const mAOBlur = pass(AO_BLUR_FRAG, { tAO: u(rtAO.texture), tDepth: u(rtScene.depthTexture), uRes: u(aoRes), uNear: u(0.1), uFar: u(1000) });
  const mComp = pass(COMP_FRAG, { tColor: u(rtScene.texture), tDepth: u(rtScene.depthTexture), tAO: u(rtAO2.texture), uInvViewProj: u(invVP), uCam: u(new THREE.Vector3()), uSunDir: u(sunDir), uSunColor: u(new THREE.Color()), uHaze: u(new THREE.Color()), uSunUv: u(new THREE.Vector2()), uAO: u(1), uVol: u(1), uDensity: u(0), uRays: u(0), uSunFront: u(0), uGroundY: u((opts.groundY ?? 0)), uUnit: u(unit) }, { RAY_SAMPLES: q.rays });
  const mBlur = pass(BLUR_FRAG, { tColor: u(rtA.texture), tDepth: u(rtScene.depthTexture), uInvViewProj: u(invVP), uPrevViewProj: u(prevVP), uFocusInv: u(new THREE.Matrix4()), uFocusPrev: u(new THREE.Matrix4()), uFocusHalf: u(new THREE.Vector3()), uShutter: u(0.5) }, { BLUR_SAMPLES: q.blur });
  const mBloom = pass(BLOOM_FRAG, { tColor: u(null), uStep: u(new THREE.Vector2()), uCut: u(0) });
  const mGrade = pass(GRADE_FRAG, { tColor: u(null), tBloom: u(rtG1.texture), uBloom: u(opts.bloom ?? 0.22), uGrade: u(1), uExposure: u(1), uContrast: u(1), uSat: u(1), uTime: u(0), uShadowTint: u(new THREE.Vector3(1, 1, 1)), uLightTint: u(new THREE.Vector3(1, 1, 1)) });
  function draw(material, to) { quad.material = material; renderer.setRenderTarget(to); renderer.render(quadScene, quadCam); }

  function resize() {
    renderer.getSize(size); const w = Math.max(4, Math.floor(size.x * renderer.getPixelRatio())), h = Math.max(4, Math.floor(size.y * renderer.getPixelRatio()));
    [rtScene, rtA, rtB].forEach(t => t.setSize(w, h)); aoRes.set(Math.ceil(w / 2), Math.ceil(h / 2)); rtAO.setSize(aoRes.x, aoRes.y); rtAO2.setSize(aoRes.x, aoRes.y); [rtG1, rtG2].forEach(t => t.setSize(Math.ceil(w / 5), Math.ceil(h / 5)));
    waters.forEach(o => o.mirror.getRenderTarget().setSize(Math.round(w * q.reflection), Math.round(h * q.reflection)));
  }

  /* motion-blur focus: the object the camera follows */
  let focus = null, focusPrev = new THREE.Matrix4(), first = true;
  /** Keep a followed car, character or ship sharp. half = half-size box in the object's local space. */
  function setFocus(object, half) { focus = object; mBlur.uniforms.uFocusHalf.value.copy(half); object.updateWorldMatrix(true, false); focusPrev.copy(object.matrixWorld); }

  function sync() {
    sharedU.rNoise.value = +on.noise; sharedU.rNormal.value = +on.normal; sharedU.rRough.value = +on.roughness; sharedU.rSSS.value = +on.sss;
    sky.visible = on.sky && !customHDRI;
    scene.environment = on.sky ? (customHDRI || envRT.texture) : null;
    scene.environmentIntensity = opts.envIntensity ?? 0.8;
    scene.background = on.sky ? (customHDRI || null) : baseBackground;
    scene.fog = on.volumetric ? null : baseFog;           // haze replaces plain fog, so it is never applied twice
    lampBase.forEach(([l, i]) => { l.intensity = on.sky ? i * 0.06 : i; });
    if (on.sky) { sun.color.copy(sunCol); sun.intensity = P.sunPower; } else { sun.color.copy(baseSun.color); sun.intensity = baseSun.intensity; }
    sharedU.rSunColor.value.copy(sun.color).multiplyScalar(sun.intensity);
    sun.castShadow = on.shadows;
    waters.forEach(o => { o.flat.visible = !on.reflection; o.mirror.visible = on.reflection; });
    particles.visible = on.particles;
    const c = mComp.uniforms; c.uAO.value = +on.ao; c.uVol.value = +on.volumetric; c.uDensity.value = opts.haze ?? P.haze; c.uRays.value = opts.rays ?? P.rays;
    c.uSunColor.value.setRGB(...P.sun); c.uHaze.value.setRGB(...P.horizon).multiplyScalar(P.skyPower);
    const g = mGrade.uniforms; g.uGrade.value = +on.grade; g.uExposure.value = opts.exposure ?? P.exposure; g.uContrast.value = P.contrast; g.uSat.value = P.saturation; g.uShadowTint.value.set(...P.shadowTint); g.uLightTint.value.set(...P.lightTint);
  }

  const tmp = new THREE.Vector3(), sunDist = sun.position.distanceTo(sun.target.position) || 100 * unit;
  function followShadow() {
    if (!target) return;
    // move in whole texels, or shadow edges shimmer while the camera travels
    const texel = extent * 2 / q.shadow, r = tmp; target.getWorldPosition(r);
    r.set(Math.round(r.x / texel) * texel, Math.round(r.y / texel) * texel, Math.round(r.z / texel) * texel);
    sun.target.position.copy(r); sun.position.copy(r).addScaledVector(sunDir, sunDist); sun.target.updateMatrixWorld();
  }

  let slow = 0, scale = 1, warm = 0, before = 0, settled = false;
  function autoScale(dt) {
    if (opts.autoScale === false || settled || dt <= 0) return;
    if (++warm < 40) return;                       // ignore start-up, when shaders compile
    slow += (dt - slow) * (slow ? 0.05 : 1);
    if (warm < 100) return;
    const apply = s => { scale = s; renderer.setPixelRatio(maxPR * s); resize(); };
    // fewer pixels only help when pixels are the problem. If the last step gained nothing, undo it and stop.
    if (before && slow > before * 0.94) { apply(scale / 0.84); settled = true; return; }
    if (slow > 1 / 36 && scale > 0.6) { before = slow; warm = 0; slow = 0; apply(scale * 0.84); } else before = 0;
  }

  function render(dt = 1 / 60) {
    autoScale(dt);
    skyU.uTime.value += dt; const time = skyU.uTime.value;
    camera.updateMatrixWorld(); followShadow();
    VP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); invVP.copy(VP).invert();
    if (first) { prevVP.copy(VP); first = false; }
    waters.forEach(o => { o.mirror.material.uniforms.uTime.value = time; });
    partU.uScale.value = rtScene.height * camera.projectionMatrix.elements[5] * 0.5;
    const auto = renderer.autoClear; renderer.autoClear = true;
    renderer.setRenderTarget(rtScene); renderer.render(scene, camera);
    if (on.ao) { mAO.uniforms.uProjY.value = camera.projectionMatrix.elements[5]; mAOBlur.uniforms.uNear.value = camera.near; mAOBlur.uniforms.uFar.value = camera.far; draw(mAO, rtAO); draw(mAOBlur, rtAO2); }
    const c = mComp.uniforms; camera.getWorldPosition(c.uCam.value);
    tmp.copy(c.uCam.value).addScaledVector(sunDir, camera.far * 0.5).project(camera); c.uSunUv.value.set(tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5);
    const facing = camera.getWorldDirection(tmp).dot(sunDir), edge = Math.max(Math.abs(c.uSunUv.value.x - 0.5), Math.abs(c.uSunUv.value.y - 0.5));
    c.uSunFront.value = on.sky ? THREE.MathUtils.smoothstep(facing, 0.15, 0.5) * (1 - THREE.MathUtils.smoothstep(edge, 0.6, 1.1)) : 0;
    draw(mComp, rtA); let last = rtA;
    if (on.motionblur) {
      if (focus) { focus.updateWorldMatrix(true, false); mBlur.uniforms.uFocusInv.value.copy(focus.matrixWorld).invert(); mBlur.uniforms.uFocusPrev.value.copy(focusPrev); }
      mBlur.uniforms.uShutter.value = (opts.shutter ?? 0.5) * Math.min(2, (1 / 60) / Math.max(dt, 1e-4)); draw(mBlur, rtB); last = rtB;
    }
    if (focus) focusPrev.copy(focus.matrixWorld);
    prevVP.copy(VP);
    if (on.grade) {
      const b = mBloom.uniforms, bw = rtG1.width, bh = rtG1.height, go = (from, to, x, y, cut) => { b.tColor.value = from.texture; b.uStep.value.set(x / bw, y / bh); b.uCut.value = cut; draw(mBloom, to); };
      go(last, rtG2, 1, 0, 1.6); go(rtG2, rtG1, 0, 1, 0); go(rtG1, rtG2, 2.6, 0, 0); go(rtG2, rtG1, 0, 2.6, 0);
    }
    mGrade.uniforms.tColor.value = last.texture; mGrade.uniforms.uTime.value = time % 10; draw(mGrade, null);
    renderer.autoClear = auto;
  }

  function setPreset(name) { if (!PRESETS[name]) throw new Error('Unknown preset: ' + name + '. Use ' + Object.keys(PRESETS).join(', ')); P = PRESETS[name]; lightFromPreset(); sync(); }
  /** Use a real .hdr file: pass the texture from HDRLoader. */
  function useHDRI(texture) { texture.mapping = THREE.EquirectangularReflectionMapping; customHDRI = texture; sync(); }
  function set(name, value) { if (!(name in on)) throw new Error('Unknown technique: ' + name + '. Use ' + Object.keys(on).join(', ')); on[name] = !!value; sync(); }
  function all(value) { for (const k in on) on[k] = !!value; sync(); }
  function dispose() {
    [rtScene, rtAO, rtAO2, rtA, rtB, rtG1, rtG2].forEach(t => { t.depthTexture?.dispose(); t.dispose(); }); [mAO, mAOBlur, mComp, mBlur, mBloom, mGrade].forEach(m => m.dispose());
    waters.forEach(o => { o.mirror.removeFromParent(); o.mirror.dispose(); o.flat.visible = true; }); envRT?.dispose(); pmrem.dispose(); detail.dispose();
    sky.removeFromParent(); particles.removeFromParent(); particles.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  }

  lightFromPreset(); patchScene(); (opts.water ? [].concat(opts.water) : []).forEach(m => addWater(m, opts.waterOptions)); sync(); resize();
  return { state: on, set, toggle: k => set(k, !on[k]), all, render, resize, patch, patchScene, addWater, emit, setFocus, setPreset, useHDRI, dispose, sunDirection: sunDir, options: opts, refresh: sync, particleColor: emM.uniforms.uColor.value };
}
