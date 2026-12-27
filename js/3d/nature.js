// nature.js - trees, rocks, grass and bushes built in code, ready for InstancedMesh.
// Every function returns a BufferGeometry with vertex colours. Pair it with the matching material from materials().
import * as THREE from 'three';
import { noise2 } from './realism.js?v=18';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.leafy = this.pass = 1; }   // leafy goes into colour alpha: 1 = light passes through, 0 = bark
  tri(a, b, c, col, na, nb = na, nc = na, colB = col, colC = col) {
    if (!na) na = nb = nc = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const v of [a, b, c]) this.p.push(v.x, v.y, v.z);
    for (const v of [na, nb, nc]) this.n.push(v.x, v.y, v.z);
    for (const v of [col, colB, colC]) this.c.push(v.r, v.g, v.b, this.leafy);
  }
  tube(from, to, r0, r1, sides, col) {
    this.leafy = 0;
    const dir = to.clone().sub(from).normalize(), u = Math.abs(dir.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), a = u.clone().cross(dir).normalize(), b = dir.clone().cross(a);
    for (let i = 0; i < sides; i++) {
      const t0 = i / sides * Math.PI * 2, t1 = (i + 1) / sides * Math.PI * 2;
      const d0 = a.clone().multiplyScalar(Math.cos(t0)).addScaledVector(b, Math.sin(t0)), d1 = a.clone().multiplyScalar(Math.cos(t1)).addScaledVector(b, Math.sin(t1));
      const p0 = from.clone().addScaledVector(d0, r0), p1 = from.clone().addScaledVector(d1, r0), q0 = to.clone().addScaledVector(d0, r1), q1 = to.clone().addScaledVector(d1, r1);
      this.tri(p0, p1, q1, col, d0, d1, d1); this.tri(p0, q1, q0, col, d0, d1, d0);
    }
    this.leafy = this.pass;
  }
  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 4));
    g.computeBoundingSphere(); return g;
  }
}
const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

/** Spruce or fir, 1 unit = 1 metre. detail 'high' is about 3000 triangles, 'low' about 125, 'far' about 40. snow 0..1. */
export function conifer({ seed = 1, height = 12, radius = 2.4, leaf = 0x2c4a26, bark = 0x4a3626, snow = 0, detail = 'high' } = {}) {
  const r = rng(seed), b = new Builder(), barkC = shade(bark, 0.7), white = new THREE.Color(0xe8eef4);
  b.tube(V(0, -0.4, 0), V(0, height * 0.94, 0), height * 0.017, 0.02, detail === 'high' ? 7 : 4, barkC);
  b.leafy = b.pass = 1 - snow * 0.8;
  if (detail !== 'high') {
    const far = detail === 'far', L = far ? 5 : 11;
    for (let k = 0; k < L; k++) {
      const t = k / L, y0 = height * (0.07 + 0.86 * t), y1 = y0 + height * (far ? 0.30 : 0.19), R = radius * Math.pow(1 - t, 0.85) + 0.15, top = V(0, Math.min(y1, height), 0), S = far ? 6 : 11;
      const rim = [...Array(S)].map((_, i) => { const a = (i + k * 0.4) / S * Math.PI * 2, q = R * (i % 2 ? 0.48 : 1.10) * (0.72 + r() * 0.5); return V(Math.cos(a) * q, y0 - (i % 2 ? -height * 0.015 : height * (0.01 + r() * 0.03)), Math.sin(a) * q); });
      for (let i = 0; i < S; i++) {
        const p = rim[i], q = rim[(i + 1) % S], c = shade(leaf, 0.62 + r() * 0.35 + t * 0.15).lerp(white, snow * 0.62), inner = shade(leaf, 0.38).lerp(white, snow * 0.4);
        const n = v => V(v.x, R * 0.55, v.z).normalize();
        b.tri(q, p, top, c, n(q), n(p), V(0, 1, 0), c, inner);
      }
    }
    return b.done();
  }
  const whorls = Math.round(height * 2.1);
  for (let k = 0; k < whorls; k++) {
    const t = k / whorls, y = height * (0.05 + 0.93 * t), len = radius * Math.pow(1 - t, 0.8) * (0.85 + r() * 0.25) + 0.12, nB = t > 0.85 ? 5 : 9;
    for (let i = 0; i < nB; i++) {
      const a = (i + r() * 0.6) / nB * Math.PI * 2 + k * 1.3, L = len * (0.75 + r() * 0.4), droop = 0.30 + (1 - t) * 0.34 + r() * 0.1;
      const out = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)), at = u => V(0, y, 0).addScaledVector(out, L * u).add(V(0, L * (0.16 * u - droop * u * u), 0));
      const col = shade(leaf, 0.60 + r() * 0.55), tipC = col.clone().multiplyScalar(1.35), dark = col.clone().multiplyScalar(0.34);
      if (snow) { col.lerp(white, snow * (0.35 + r() * 0.55)); tipC.lerp(white, snow * 0.75); }
      const N = V(out.x * 0.75, 0.75, out.z * 0.75).normalize(), F = 5;
      for (let f = 0; f < F; f++) {
        const u0 = 0.12 + f / F * 0.88, u1 = Math.min(1, u0 + 0.30), w = L * 0.40 * (1 - u0 * 0.7) * (0.8 + r() * 0.4), s0 = at(u0), s1 = at(u1), c0 = dark.clone().lerp(col, u0);
        for (const s of [-1, 1]) { const tip = at(Math.min(1.04, u0 + 0.26)).addScaledVector(side, s * w).add(V(0, -w * 0.22, 0)); b.tri(s0, s > 0 ? tip : s1, s > 0 ? s1 : tip, c0, N, N, N, s > 0 ? tipC : col, s > 0 ? col : tipC); }
      }
    }
  }
  return b.done();
}

/** Broadleaf tree, birch, bush or flat-topped acacia: change shape with spread, flat and trunk. */
export function broadleaf({ seed = 1, height = 8, spread = 3, flat = 0.8, trunk = 0.45, leaf = 0x55702c, bark = 0x5a4634, clusters = 14, leaves = 42, leafSize = 0.34, detail = 'high' } = {}) {
  const r = rng(seed), b = new Builder(), barkC = shade(bark, 1), hi = detail === 'high', far = detail === 'far', fork = V((r() - 0.5) * 0.6, height * trunk, (r() - 0.5) * 0.6), cy = height - spread * flat * 0.55;
  const r0 = height * 0.016 + 0.05, r1 = r0 * 0.62, top = V(fork.x * 0.6, Math.max(fork.y, cy), fork.z * 0.6), tall = top.y - fork.y > spread * 0.3;
  if (trunk > 0) { b.tube(V(0, -0.4, 0), fork, r0, r1, hi ? 8 : 4, barkC); if (tall) b.tube(fork, top, r1, 0.025, hi ? 6 : 3, barkC); }
  const n = hi ? clusters : Math.ceil(clusters * (far ? 0.45 : 0.6)), per = hi ? leaves : Math.ceil(leaves / (far ? 14 : 7)), size = hi ? leafSize : leafSize * (far ? 3.8 : 2.5), centre = V(0, cy, 0);
  for (let k = 0; k < n; k++) {
    const a = k * 2.399963 + r() * 0.5, q = Math.sqrt((k + 0.5) / n), up = (r() - 0.35) * flat, c = V(Math.cos(a) * spread * q * 0.82, cy + up * spread * (1 - q * 0.45), Math.sin(a) * spread * q * 0.82);
    if (trunk > 0 && !far && (hi || k % 2 === 0)) { const from = tall ? fork.clone().lerp(top, Math.max(0, Math.min(0.92, (c.y - Math.hypot(c.x, c.z) * 0.8 - fork.y) / (top.y - fork.y)))) : fork; b.tube(from, c, r1 * (tall ? 0.34 : 0.55), 0.01, hi ? 5 : 3, barkC); }
    const R = spread * (0.34 + r() * 0.16), tone = 0.72 + r() * 0.5;
    for (let i = 0; i < per; i++) {
      const th = r() * 6.2832, z = r() * 2 - 1, rr = Math.cbrt(0.35 + r() * 0.65), d = V(Math.sqrt(1 - z * z) * Math.cos(th), z * (0.35 + flat * 0.45), Math.sqrt(1 - z * z) * Math.sin(th));
      const p = c.clone().addScaledVector(d, R * rr), N = p.clone().sub(centre).multiplyScalar(0.6 / spread).add(d).add(V(0, 0.35, 0)).normalize();
      const u = V(r() - 0.5, (r() - 0.5) * 0.7, r() - 0.5).normalize(), w = u.clone().cross(V(r() - 0.5, r(), r() - 0.5)).normalize(), s = size * (0.6 + r() * 0.8);
      const col = shade(leaf, tone * (0.55 + 0.35 * (d.y + 1) * rr + r() * 0.25)), A = p.clone().addScaledVector(u, s), B = p.clone().addScaledVector(w, s * 0.5), C = p.clone().addScaledVector(u, -s), D = p.clone().addScaledVector(w, -s * 0.5);
      b.tri(A, B, C, col, N); b.tri(A, C, D, col, N);
    }
  }
  return b.done();
}

export function rock({ seed = 1, color = 0x7a7064, detail = 2, squash = 0.7 } = {}) {
  let g = new THREE.IcosahedronGeometry(1, detail); const p = g.attributes.position, v = V(0, 0, 0), c = [], col = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const s = seed * 7.13, k = 1 + 0.42 * noise2(v.x * 1.3 + s, v.y * 1.3 + v.z * 1.7) + 0.16 * noise2(v.x * 3.7 - v.z * 2, v.y * 3.9 + s);
    v.multiplyScalar(k); v.y *= squash; v.x = Math.max(-0.85, Math.min(0.9, v.x)); p.setXYZ(i, v.x, v.y, v.z); col.set(color).multiplyScalar(0.75 + 0.3 * k + (v.y > 0.25 ? 0.12 : 0)); c.push(col.r, col.g, col.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}

/** One tuft of curved blades. Scatter tens of thousands with InstancedMesh. */
export function grassTuft({ seed = 1, blades = 8, height = 0.42, spread = 0.22, base = 0x3a4420, tip = 0x9a8f4a } = {}) {
  const r = rng(seed), b = new Builder(), cb = new THREE.Color(base), ct = new THREE.Color(tip), N = V(0, 1, 0);
  for (let i = 0; i < blades; i++) {
    const a = r() * 6.2832, d = Math.sqrt(r()) * spread, h = height * (0.55 + r() * 0.65), lean = h * (0.15 + r() * 0.5), w = 0.011 + r() * 0.012, dir = V(Math.cos(a), 0, Math.sin(a)), s = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(w), o = dir.clone().multiplyScalar(d);
    const m = o.clone().addScaledVector(dir, lean * 0.3).add(V(0, h * 0.6, 0)), t = o.clone().addScaledVector(dir, lean).add(V(0, h, 0)), cm = cb.clone().lerp(ct, 0.55), n = N.clone().addScaledVector(dir, 0.35).normalize();
    const A = o.clone().sub(s), B = o.clone().add(s), C = m.clone().sub(s.clone().multiplyScalar(0.75)), D = m.clone().add(s.clone().multiplyScalar(0.75));
    b.tri(A, B, D, cb, n, n, n, cb, cm); b.tri(A, D, C, cb, n, n, n, cm, cm); b.tri(C, D, t, cm, n, n, n, cm, ct);
  }
  return b.done();
}

export function materials() {
  const mk = (realism, extra) => Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, ...extra }), { userData: { realism } });
  return {
    leaf: mk({ noise: 0.45, normal: 0, roughness: 0.2, translucency: 0.6 }, { side: THREE.DoubleSide, roughness: 0.75 }),
    grass: mk({ noise: 0.7, normal: 0, roughness: 0.2, translucency: 0.55 }, { side: THREE.DoubleSide, roughness: 0.8 }),
    rock: mk({ noise: 0.8, normal: 1.0, roughness: 0.5, scale: 1.4 }, { roughness: 0.88 }),
  };
}
