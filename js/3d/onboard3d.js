/* ============================================================
   onboard3d.js : the 3D stage view.
   Takes over ONBOARD.init / draw / resize. The road is integrated
   from the same segments the simulation times you on; the simulation
   itself is not touched. If WebGL or modules are missing, the flat
   canvas view in onboard.js carries on as before.
   ============================================================ */
import * as THREE from 'three';
import { createRealism, fbm2, noise2, NO_REFLECT } from './realism.js?v=18';
import { conifer, broadleaf, rock, grassTuft, materials, rng } from './nature.js?v=18';
import { buildCar } from './car.js?v=18';

const V3 = THREE.Vector3, clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, smooth = THREE.MathUtils.smoothstep;
const STEP = 2, TILE = 96, VIEW = 470, CHUNK = 48, AHEAD = 430, BEHIND = 60;

/* ---------- the look of each rally ---------- */
const LOOK = {
  montecarlo: { preset: 'winter', relief: 62, wave: 300, ground: 0x59603f, ground2: 0x6f6a55, road: 0x3a3c40, dirt: 0x77736a, lake: 0, trees: [['spruce', 0.75], ['bare', 0.25]], density: 0.62, leaf: 0x2f4a2c, grass: [0x39401f, 0x8f8755], rock: 0x8b8983, rocks: 1.2, armco: true, snow: 0.12 },
  sweden:     { preset: 'winter', relief: 16, wave: 420, ground: 0xdfe7ee, ground2: 0xcdd9e4, road: 0xd5dfe7, dirt: 0xe6edf2, lake: 0.22, ice: true, trees: [['spruce', 0.8], ['bare', 0.2]], density: 0.80, leaf: 0x2a4030, grass: null, rock: 0x9aa2a8, rocks: 0.3, snow: 0.8 },
  finland:    { preset: 'golden', relief: 20, wave: 380, ground: 0x4c5a28, ground2: 0x6a6234, road: 0xa98a62, dirt: 0xa07c54, lake: 0.30, trees: [['spruce', 0.6], ['birch', 0.4]], density: 0.80, leaf: 0x2f5026, grass: [0x34481a, 0xa09a4c], rock: 0x85817a, rocks: 0.5 },
  sardinia:   { preset: 'noon', relief: 44, wave: 330, ground: 0x8c7a4a, ground2: 0x9d8354, road: 0xc09a68, dirt: 0xb08a5a, lake: 0, trees: [['scrub', 0.8], ['oak', 0.2]], density: 0.42, leaf: 0x59682f, grass: [0x6d6330, 0xc9b56c], rock: 0xa89a86, rocks: 2.4 },
  safari:     { preset: 'golden', relief: 24, wave: 520, ground: 0x94783f, ground2: 0xa98a4c, road: 0xb4764a, dirt: 0xa8623a, lake: 0.10, trees: [['acacia', 0.42], ['scrub', 0.58]], density: 0.15, leaf: 0x66742f, grass: [0x77672e, 0xd9bd70], rock: 0x7d6a58, rocks: 0.9 },
  wales:      { preset: 'overcast', relief: 48, wave: 330, ground: 0x4a5a2c, ground2: 0x66603a, road: 0x77705c, dirt: 0x6a5e48, lake: 0.10, trees: [['spruce', 0.9], ['oak', 0.1]], density: 0.88, leaf: 0x2c4a2a, grass: [0x31441c, 0x86893f], rock: 0x74756f, rocks: 0.8 },
  japan:      { preset: 'overcast', relief: 58, wave: 290, ground: 0x43552a, ground2: 0x5d5a34, road: 0x3b3d40, dirt: 0x66604e, lake: 0.08, trees: [['spruce', 0.55], ['maple', 0.45]], density: 0.85, leaf: 0x34532b, grass: [0x34481d, 0x7f8a40], rock: 0x777a74, rocks: 0.7, armco: true },
  chile:      { preset: 'golden', relief: 40, wave: 400, ground: 0x66692f, ground2: 0x857643, road: 0xb08a60, dirt: 0xa67a50, lake: 0.06, trees: [['spruce', 0.65], ['oak', 0.35]], density: 0.50, leaf: 0x37562b, grass: [0x4d5722, 0xbcab5c], rock: 0x86796a, rocks: 0.6 },
};

/* ================================================================
   ROAD AND TERRAIN MATHS
   ================================================================ */
class World {
  constructor(stage, rally) {
    this.stage = stage; this.look = LOOK[rally.id] || LOOK.finland; this.seed = stage.seed % 997;
    const n = this.n = Math.ceil(stage.length / STEP) + 1, k = new Float32Array(n), w = new Float32Array(n);
    let si = 0; const segs = stage.segs, nar = stage.def.narrow;
    this.haz = new Array(n);
    for (let i = 0; i < n; i++) {
      const d = i * STEP; while (si < segs.length - 1 && segs[si].end <= d) si++;
      const s = segs[si]; k[i] = s.len ? (s.angle || 0) / s.len : 0;
      w[i] = (3.9 - nar * 1.5) * (s.haz === 'narrows' ? 0.72 : s.haz === 'bridge' ? 0.82 : 1); this.haz[i] = s.haz;
    }
    this.k = box(box(k, 5), 4); this.w = box(w, 8);
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.h = new Float32Array(n); this.y = new Float32Array(n);
    let h = 0, x = 0, z = 0;
    for (let i = 0; i < n; i++) { this.x[i] = x; this.z[i] = z; this.h[i] = h; h += this.k[i] * STEP; x += Math.sin(h) * STEP; z -= Math.cos(h) * STEP; }
    // the road follows the land, smoothed, plus the stage's own crests
    const land = new Float32Array(n); for (let i = 0; i < n; i++) land[i] = this.land(this.x[i], this.z[i]);
    if (this.look.lake) { const s = Float32Array.from(land).sort(); this.water = s[Math.floor(n * this.look.lake * 0.75)] - 0.6; } else this.water = -1e4;
    const base = box(box(land, 24), 18), j = stage.def.jumps, r = stage.def.rough;
    for (let i = 0; i < n; i++) { const d = i * STEP; this.y[i] = Math.max(base[i], this.water + 1.5) + Math.sin(d * 0.0121 + 1.7) * (0.5 + j * 1.5) + Math.sin(d * 0.041 + 4.1) * (0.08 + r * 0.22); const over = this.y[i] - this.water - 1.1; if (over < 1.5) this.y[i] = this.water + 1.1 + 1.5 * Math.exp((over - 1.5) / 1.5); }
    this.cells = new Map(); for (let i = 0; i < n; i += 2) { const c = this.key(this.x[i], this.z[i]); (this.cells.get(c) || this.cells.set(c, []).get(c)).push(i); }
  }
  key(x, z) { return Math.floor(x / TILE) + ',' + Math.floor(z / TILE); }
  land(x, z) {
    const s = this.seed, L = this.look, a = fbm2(x / L.wave + s, z / L.wave - s, 3), b = noise2(x / 1100 + s * 0.3, z / 1100 + 9);
    return a * L.relief + b * L.relief * 0.9 + fbm2(x / 60 + 5, z / 60, 2) * L.relief * 0.045;
  }
  near(x, z, pad) { const o = [], x0 = Math.floor((x - pad) / TILE), x1 = Math.floor((x + TILE + pad) / TILE), z0 = Math.floor((z - pad) / TILE), z1 = Math.floor((z + TILE + pad) / TILE);
    for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const c = this.cells.get(a + ',' + b); if (c) for (const i of c) if (this.x[i] > x - pad && this.x[i] < x + TILE + pad && this.z[i] > z - pad && this.z[i] < z + TILE + pad) o.push(i); }
    return o; }
  /* nearest point of road: writes distance, road height and half width */
  road(x, z, list, out) {
    let best = 1e9, bi = -1; for (const i of list) { const dx = this.x[i] - x, dz = this.z[i] - z, d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } }
    if (bi < 0) { out.d = 1e4; return out; }
    const a = Math.max(0, bi - 2), b = Math.min(this.n - 1, bi + 2), tx = this.x[b] - this.x[a], tz = this.z[b] - this.z[a], t = clamp(((x - this.x[a]) * tx + (z - this.z[a]) * tz) / (tx * tx + tz * tz || 1), 0, 1), f = a + (b - a) * t, i = Math.floor(f), q = f - i, i2 = Math.min(this.n - 1, i + 1);
    const px = lerp(this.x[i], this.x[i2], q), pz = lerp(this.z[i], this.z[i2], q);
    out.d = Math.hypot(x - px, z - pz); out.y = lerp(this.y[i], this.y[i2], q); out.w = lerp(this.w[i], this.w[i2], q); return out;
  }
  /* terrain height: natural land, cut and filled to meet the road, ditch beside it */
  height(x, z, list, out, coarse) {
    const L = this.land(x, z); this.road(x, z, list, out); if (out.d > 200) return L;
    const e = out.w + 1.3, d = out.d, reach = e + 7 + Math.min(34, Math.abs(L - out.y) * 2.4), t = smooth(d, e + 1.2, reach);
    let y = lerp(out.y, L, t); y -= Math.exp(-((d - e - 1.1) ** 2) / 0.9) * 0.34; y -= (1 - smooth(d, e - 1.0, e + (coarse ? 5 : 0.2))) * (coarse ? 1.3 : 0.40);
    if (this.look.snow > 0.5) y += Math.exp(-((d - e - 0.9) ** 2) / 0.8) * 1.05;           // ploughed bank
    return y;
  }
  at(d, out = {}) { const f = clamp(d / STEP, 0, this.n - 1.001), i = Math.floor(f), t = f - i, j = i + 1; out.x = lerp(this.x[i], this.x[j], t); out.z = lerp(this.z[i], this.z[j], t); out.y = lerp(this.y[i], this.y[j], t); out.h = lerp(this.h[i], this.h[j], t); out.k = lerp(this.k[i], this.k[j], t); out.w = lerp(this.w[i], this.w[j], t); out.g = (this.y[j] - this.y[i]) / STEP; out.haz = this.haz[i]; return out; }
}
function box(a, r) { const n = a.length, o = new Float32Array(n); let s = 0, c = 0; for (let i = 0; i < Math.min(n, r); i++) { s += a[i]; c++; } for (let i = 0; i < n; i++) { if (i + r < n) { s += a[i + r]; c++; } if (i - r - 1 >= 0) { s -= a[i - r - 1]; c--; } o[i] = s / c; } return o; }

/* ================================================================
   THE VIEW
   ================================================================ */
function createView(canvas, stage, rally, player, weather, quality) {
  const world = new World(stage, rally), L = world.look, night = !!weather.night, snowy = stage.surf === 'snow', tarmac = stage.surf === 'tarmac';
  const Q = { low: { grass: 0.35, trees: 0.55, view: 330 }, medium: { grass: 0.75, trees: 0.85, view: 430 }, high: { grass: 1, trees: 1, view: VIEW } }[quality];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(56, 1, 0.12, 2600); camera.layers.enable(NO_REFLECT);
  const sun = new THREE.DirectionalLight(0xffffff, 3); const az = (stage.seed % 628) / 100; sun.position.set(Math.sin(az) * 160, 60, Math.cos(az) * 160); scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xcfe0f0, 0x6a6250, 1.4));
  const width = Math.max(320, canvas.clientWidth || 960), height = Math.max(200, canvas.clientHeight || 540); renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix();

  /* materials */
  const R = (m, r) => (m.userData.realism = r, m), nat = materials();
  const groundM = R(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: snowy ? 0.7 : 0.95 }), { noise: snowy ? 0.10 : 0.9, normal: snowy ? 0.55 : 1.15, roughness: 0.3, scale: 0.8 });
  const roadM = R(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: tarmac ? 0.82 : snowy ? 0.45 : 0.95 }), { noise: snowy ? 0.16 : tarmac ? 0.45 : 0.85, normal: tarmac ? 0.55 : 1.3, roughness: 0.5, scale: tarmac ? 2.4 : 1.7 });
  const lineM = R(new THREE.MeshStandardMaterial({ color: 0xcfcdc2, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { noise: 0.8, normal: 0.3, roughness: 0.3 });
  const armcoM = R(new THREE.MeshStandardMaterial({ color: 0xa9b0b5, roughness: 0.42, metalness: 0.75, side: THREE.DoubleSide }), { noise: 0.45, normal: 0.12, roughness: 0.5 });
  const col = (h, k = 1) => new THREE.Color(h).multiplyScalar(k), cG = col(L.ground), cG2 = col(L.ground2), cR = col(L.road), cD = col(L.dirt), cRock = col(L.rock), cSnow = col(0xe6edf3);

  /* ---------- plants ---------- */
  const kinds = {
    spruce: (s, d) => conifer({ seed: s, height: 13 + s % 3 * 2.5, radius: 2.3 + s % 2 * 0.4, leaf: L.leaf, snow: L.snow || 0, detail: d }),
    birch: (s, d) => broadleaf({ seed: s, height: 12, spread: 2.2, flat: 1.5, trunk: 0.42, leaf: 0x7f9a35, bark: 0xd8d4c8, clusters: 15, leaves: 40, leafSize: 0.24, detail: d }),
    oak: (s, d) => broadleaf({ seed: s, height: 8.5, spread: 3.6, flat: 0.85, trunk: 0.34, leaf: L.leaf, bark: 0x5a4a3a, clusters: 17, leaves: 46, leafSize: 0.32, detail: d }),
    maple: (s, d) => broadleaf({ seed: s, height: 9, spread: 3.2, flat: 0.9, trunk: 0.36, leaf: [0xb0522a, 0xc2852f, 0x7f7d30][s % 3], bark: 0x4c4038, clusters: 16, leaves: 44, leafSize: 0.28, detail: d }),
    acacia: (s, d) => broadleaf({ seed: s, height: 7.5, spread: 4.8, flat: 0.20, trunk: 0.55, leaf: L.leaf, bark: 0x5b4632, clusters: 20, leaves: 44, leafSize: 0.26, detail: d }),
    scrub: (s, d) => broadleaf({ seed: s, height: 1.7, spread: 1.25, flat: 0.75, trunk: 0.1, leaf: L.leaf, bark: 0x5b4a38, clusters: 9, leaves: 40, leafSize: 0.15, detail: d }),
    bare: (s, d) => broadleaf({ seed: s, height: 9, spread: 2.4, flat: 1.3, trunk: 0.4, leaf: snowy ? 0xb9c3cb : 0x7c6f5c, bark: 0x5d5148, clusters: 16, leaves: 9, leafSize: 0.2, detail: d }),
  };
  const VAR = 3, plants = L.trees.map(([name, share]) => ({ name, share, high: [], low: [], far: [] })), CAP = 1400;
  const inst = (geo, mat, cap, shadow, layer) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (layer) m.layers.set(layer); scene.add(m); return m; };
  for (const p of plants) for (let v = 0; v < VAR; v++) { const s = v + 1 + (p.name.length * 3); p.high.push(inst(kinds[p.name](s, 'high'), nat.leaf, 220, true)); p.low.push(inst(kinds[p.name](s, 'low'), nat.leaf, 700, quality !== 'low')); p.far.push(inst(kinds[p.name](s, 'far'), nat.leaf, CAP, false)); }
  const rockI = [1, 2, 3].map(s => inst(rock({ seed: s, color: L.rock }), nat.rock, 700, true));
  const stoneI = tarmac || snowy ? null : inst(rock({ seed: 5, color: col(L.road).lerp(col(L.rock), 0.5).multiplyScalar(1.05).getHex(), detail: 1 }), nat.rock, 1500, true, NO_REFLECT);
  const grassI = L.grass ? [1, 2, 3].map(s => inst(grassTuft({ seed: s, base: L.grass[0], tip: L.grass[1], height: rally.id === 'safari' ? 0.62 : 0.44, blades: 7, spread: 0.34 }), nat.grass, 9000, false, NO_REFLECT)) : [];

  /* ---------- terrain tiles ---------- */
  const tiles = new Map(), out = {}, tmpC = new THREE.Color();
  function tileGeometry(tx, tz, segs) {
    const n = segs + 1, x0 = tx * TILE, z0 = tz * TILE, st = TILE / segs, list = world.near(x0, z0, 70), hs = new Float32Array((n + 2) * (n + 2)), ds = new Float32Array((n + 2) * (n + 2)), coarse = segs < 30;
    for (let j = -1; j <= n; j++) for (let i = -1; i <= n; i++) { const q = (j + 1) * (n + 2) + i + 1; hs[q] = world.height(x0 + i * st, z0 + j * st, list, out, coarse); ds[q] = out.d - (out.w || 0); }
    const pos = [], nor = [], colr = [], idx = [], at = (i, j) => hs[(j + 1) * (n + 2) + i + 1];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i * st, z = z0 + j * st, y = at(i, j), nx = at(i - 1, j) - at(i + 1, j), nz = at(i, j - 1) - at(i, j + 1), l = Math.hypot(nx, 2 * st, nz), ny = 2 * st / l, d = ds[(j + 1) * (n + 2) + i + 1];
      pos.push(x, y, z); nor.push(nx / l, ny, nz / l);
      tmpC.copy(cG).lerp(cG2, clamp(0.5 + fbm2(x / 34, z / 34 + 40, 3) * 1.5, 0, 1)); tmpC.lerp(cRock, smooth(1 - ny, 0.10, 0.26) * 0.8); tmpC.lerp(cD, (1 - smooth(d, 0.6, 3.4 + noise2(x / 5, z / 5))) * (snowy ? 0.3 : 0.85));
      if (L.snow && !snowy) tmpC.lerp(cSnow, clamp(L.snow * 2.2 + fbm2(x / 20, z / 20, 3) * 2.2, 0, 1) * smooth(ny, 0.75, 0.95) * smooth(d, 0.5, 4));
      if (y < world.water + 0.8) tmpC.lerp(cD, 0.6).multiplyScalar(0.62); colr.push(tmpC.r, tmpC.g, tmpC.b);
    }
    for (let j = 0; j < segs; j++) for (let i = 0; i < segs; i++) { const a = j * n + i, b = a + 1, c = a + n, e = c + 1; idx.push(a, c, b, b, c, e); }
    // skirts hide the seam between fine and coarse tiles
    const edge = (ids, flip) => { const o = pos.length / 3; ids.forEach(q => { pos.push(pos[q * 3], pos[q * 3 + 1] - 2.5, pos[q * 3 + 2]); nor.push(nor[q * 3], nor[q * 3 + 1], nor[q * 3 + 2]); colr.push(colr[q * 3], colr[q * 3 + 1], colr[q * 3 + 2]); }); for (let i = 0; i < ids.length - 1; i++) flip ? idx.push(ids[i], ids[i + 1], o + i, ids[i + 1], o + i + 1, o + i) : idx.push(ids[i], o + i, ids[i + 1], ids[i + 1], o + i, o + i + 1); };
    const rg = [...Array(n).keys()]; edge(rg, true); edge(rg.map(i => segs * n + i), false); edge(rg.map(i => i * n), false); edge(rg.map(i => i * n + segs), true);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g;
  }
  const E = new THREE.Euler(), qt = new THREE.Quaternion(), P = new V3(), S = new V3(), M4 = new THREE.Matrix4();
  function plantTile(tx, tz) {
    const r = rng((tx * 73856093) ^ (tz * 19349663) ^ stage.seed), x0 = tx * TILE, z0 = tz * TILE, list = world.near(x0, z0, 70), trees = [], rocks = [], G = 5.6, N = Math.floor(TILE / G);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = x0 + (i + r()) * G, z = z0 + (j + r()) * G, a = r(), b = r(), c = r(), e = r(), f = r();
      const stand = smooth(fbm2(x / 90 + 3, z / 90 + 8, 3), -0.38, 0.18), y = world.height(x, z, list, out), d = out.d - (out.w || 0); if (y < world.water + 0.5) continue;
      if (f < 0.045 * L.rocks && d > 2.0) { rocks.push([x, y - 0.12, z, 0.22 + b * b * 1.3, a * 6.28, Math.floor(c * 3)]); continue; }
      if (a > L.density * Q.trees * lerp(0.35, 1, stand)) continue;
      let k = 0, acc = plants[0].share; while (b > acc && k < plants.length - 1) acc += plants[++k].share; const small = plants[k].name === 'scrub'; if (d < (small ? 2.6 : 4.6 - stage.def.narrow * 0.8)) continue;
      trees.push([x, y - 0.1, z, 0.62 + c * 0.62, e * 6.28, k, Math.floor(f * 97) % VAR]);
    }
    return { trees, rocks };
  }
  const queue = []; let lastKey = '';
  function updateTiles(cx, cz, budget) {
    const key = Math.floor(cx / 24) + ',' + Math.floor(cz / 24);
    if (key !== lastKey) {
      lastKey = key; const rad = Math.ceil(Q.view / TILE), tx0 = Math.floor(cx / TILE), tz0 = Math.floor(cz / TILE), want = new Set(); queue.length = 0;
      for (let a = -rad; a <= rad; a++) for (let b = -rad; b <= rad; b++) {
        const tx = tx0 + a, tz = tz0 + b, d = Math.hypot((tx + 0.5) * TILE - cx, (tz + 0.5) * TILE - cz); if (d > Q.view + TILE * 0.5) continue;
        const k = tx + ',' + tz, lod = d < 150 ? 48 : 12; want.add(k); const t = tiles.get(k); if (!t || (t.lod < lod) || (t.lod > lod && d > 210)) queue.push({ k, tx, tz, lod, d });
      }
      for (const [k, t] of tiles) if (!want.has(k)) { scene.remove(t.mesh); t.mesh.geometry.dispose(); tiles.delete(k); dirty = true; }
      queue.sort((a, b) => a.d - b.d);
    }
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < budget) {
      const q = queue.shift(), old = tiles.get(q.k), g = tileGeometry(q.tx, q.tz, q.lod);
      if (old) { old.mesh.geometry.dispose(); old.mesh.geometry = g; old.lod = q.lod; } else { const mesh = new THREE.Mesh(g, groundM); mesh.receiveShadow = true; mesh.castShadow = false; scene.add(mesh); tiles.set(q.k, { mesh, lod: q.lod, ...plantTile(q.tx, q.tz) }); }
      dirty = true;
    }
  }
  let dirty = true; const lastFill = new V3(1e9, 0, 0), lastDir = new V3(), dir = new V3(), HIGH = { low: 32, medium: 46, high: 64 }[quality] ** 2, LOW = { low: 95, medium: 130, high: 190 }[quality] ** 2;
  const upload = m => { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.instanceMatrix.needsUpdate = true; };   // send only what is drawn
  function fillPlants(cx, cz) {
    camera.getWorldDirection(dir); dir.y = 0; dir.normalize();
    if (Math.hypot(cx - lastFill.x, cz - lastFill.z) < 10 && dir.dot(lastDir) > 0.995 && !(dirty && queue.length === 0)) return; dirty = false; lastFill.set(cx, 0, cz); lastDir.copy(dir);
    // skip plants outside the view, with room for turning. Close ones stay, because their shadows can fall into view.
    const half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect) + 0.20, lim = Math.cos(Math.min(half, 1.5)), seen = (dx, dz, d2) => d2 < 1100 || dx * dir.x + dz * dir.z > lim * Math.sqrt(d2);
    for (const p of plants) for (let v = 0; v < VAR; v++) p.high[v].count = p.low[v].count = p.far[v].count = 0; rockI.forEach(m => { m.count = 0; });
    const put = (m, x, y, z, s, rot, tilt, sy = s) => { if (m.count >= m.instanceMatrix.count) return; m.setMatrixAt(m.count++, M4.compose(P.set(x, y, z), qt.setFromEuler(E.set(tilt, rot, tilt * 0.6)), S.set(s, sy, s))); };
    for (const t of tiles.values()) {
      for (const [x, y, z, s, rot, k, v] of t.trees) { const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz; if (!seen(dx, dz, d2)) continue; const p = plants[k], m = d2 < HIGH && p.high[v].count < 220 ? p.high[v] : d2 < LOW && p.low[v].count < 700 ? p.low[v] : p.far[v]; put(m, x, y, z, s, rot, 0.02); }
      for (const [x, y, z, s, rot, v] of t.rocks) if ((x - cx) ** 2 + (z - cz) ** 2 < 30000 && seen(x - cx, z - cz, (x - cx) ** 2 + (z - cz) ** 2)) put(rockI[v], x, y, z, s, rot, s * 0.4);
    }
    for (const p of plants) for (const m of [...p.high, ...p.low, ...p.far]) upload(m); rockI.forEach(upload);
  }

  /* ---------- road chunks, with grass and barriers beside them ---------- */
  const chunks = new Map(), prof = [-1.42, -1.2, -1.02, -0.93, -0.74, -0.56, -0.40, -0.2, 0, 0.2, 0.40, 0.56, 0.74, 0.93, 1.02, 1.2, 1.42];
  function buildChunk(c) {
    const i0 = c * CHUNK / STEP, rows = CHUNK / STEP + 1, m = prof.length, pos = [], colr = [], idx = [], linesP = [], linesI = [], obj = new THREE.Group(), r = rng(c * 7919 + stage.seed);
    for (let j = 0; j < rows; j++) {
      const i = Math.min(world.n - 1, i0 + j), x = world.x[i], z = world.z[i], h = world.h[i], w = world.w[i], cs = Math.cos(h), sn = Math.sin(h), camber = clamp(world.k[i] * 5.5, -0.07, 0.07), d = i * STEP;
      prof.forEach((u, q) => {
        const a = Math.abs(u), jag = a > 1 ? noise2(d * 0.23, u * 3) * 0.35 : 0, off = u * w + Math.sign(u) * jag; let y = world.y[i] - off * camber;
        const rut = tarmac ? 0 : Math.exp(-(((a - 0.56) / 0.13) ** 2)); y -= rut * (0.045 + stage.def.rough * 0.05); y += tarmac ? 0 : noise2(d * 0.31, off * 0.7) * 0.05 * (0.4 + stage.def.rough);
        if (a > 1.1) y -= a > 1.3 ? 0.62 : 0.10; else if (a > 0.98) y += tarmac ? -0.03 : 0.05; else y += (1 - a * a) * 0.05;
        pos.push(x + cs * off, y + 0.03, z + sn * off);
        tmpC.copy(cR); if (tarmac) { tmpC.multiplyScalar(1 - 0.14 * Math.exp(-(((a - 0.45) / 0.2) ** 2))); if (a > 1) tmpC.lerp(cD, 0.85); if (L.snow) tmpC.lerp(cSnow, a > 0.95 ? 0.35 : 0); }
        else if (snowy) { tmpC.multiplyScalar(1 - rut * 0.24); tmpC.lerp(col(0x9fb6c8), rut * 0.4); } else { tmpC.multiplyScalar(1 - rut * 0.25 + (a < 0.3 ? 0.05 : 0)); if (a > 0.9) tmpC.lerp(cD, 0.7).multiplyScalar(0.92); }
        colr.push(tmpC.r, tmpC.g, tmpC.b);
      });
      if (j < rows - 1) for (let q = 0; q < m - 1; q++) { const a = j * m + q, b = a + 1, e = a + m, f = e + 1; idx.push(a, b, e, b, f, e); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); g.setIndex(idx); g.computeVertexNormals(); const road = new THREE.Mesh(g, roadM); road.receiveShadow = true; obj.add(road);
    if (tarmac) { // centre dashes and edge lines
      const o = {}, strip = (d0, d1, u, half) => { const b = linesP.length / 3, n = Math.max(1, Math.ceil((d1 - d0) / 2)); for (let s = 0; s <= n; s++) { world.at(d0 + (d1 - d0) * s / n, o); const cs = Math.cos(o.h), sn = Math.sin(o.h), camber = clamp(o.k * 5.5, -0.07, 0.07); for (const e of [-half, half]) { const f = u * o.w + e; linesP.push(o.x + cs * f, o.y - f * camber + (1 - u * u) * 0.05 + 0.042, o.z + sn * f); } if (s < n) { const a = b + s * 2; linesI.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } };
      const d0 = c * CHUNK; if (world.w[Math.min(world.n - 1, i0)] > 2.7) for (let d = 0; d < CHUNK; d += 8) strip(d0 + d, d0 + d + 3, 0, 0.05); strip(d0, d0 + CHUNK, -0.92, 0.045); strip(d0, d0 + CHUNK, 0.92, 0.045);
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(linesP, 3)); lg.setIndex(linesI); lg.computeVertexNormals(); const lm = new THREE.Mesh(lg, lineM); lm.receiveShadow = true; obj.add(lm);
    }
    const mid = world.at(c * CHUNK + CHUNK / 2), list = world.near(mid.x - TILE / 2, mid.z - TILE / 2, 60);
    if (L.armco) { // barrier on the outside of corners
      const k = mid.k; if (Math.abs(k) > 0.0045) { const side = -Math.sign(k), ap = [], ai = [], o = {}; const sec = [[0, 0.42], [0.05, 0.50], [0, 0.58], [0.05, 0.66], [0, 0.74]];
        for (let s = 0; s <= 24; s++) { world.at(c * CHUNK + s * 2, o); const off = side * (o.w + 1.15), x = o.x + Math.cos(o.h) * off, z = o.z + Math.sin(o.h) * off; for (const [a, y] of sec) ap.push(x - Math.cos(o.h) * side * a, o.y + y, z - Math.sin(o.h) * side * a); if (s < 24) for (let q = 0; q < 4; q++) { const a = s * 5 + q; ai.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
          if (s % 2 === 0) { const post = new THREE.Mesh(postG, armcoM); post.position.set(x + Math.cos(o.h) * side * 0.06, o.y + 0.25, z + Math.sin(o.h) * side * 0.06); post.rotation.y = -o.h; post.castShadow = true; obj.add(post); } }
        const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(ap, 3)); bg.setIndex(ai); bg.computeVertexNormals(); const bm = new THREE.Mesh(bg, armcoM); bm.castShadow = bm.receiveShadow = true; obj.add(bm); }
    }
    // loose stones along the edges and between the ruts
    const stones = []; if (!tarmac && !snowy) { const o = {}, n = Math.round((60 + stage.def.rough * 190) * Q.grass); for (let q = 0; q < n; q++) { const d = c * CHUNK + r() * CHUNK, u = (r() < 0.5 ? -1 : 1) * (r() < 0.75 ? 0.92 + r() * 0.5 : r() * 0.42); world.at(d, o); const f = u * o.w, a = Math.abs(u), s = 0.02 + Math.pow(r(), 4) * (a > 0.8 ? 0.12 : 0.03); stones.push(...M4.compose(P.set(o.x + Math.cos(o.h) * f, o.y - f * clamp(o.k * 5.5, -0.07, 0.07) + (a > 1.1 ? -0.03 : 0.06), o.z + Math.sin(o.h) * f), qt.setFromEuler(E.set(r() * 3, r() * 6, 0)), S.set(s, s, s)).elements); } }
    // grass: thick by the verge, thinning outward
    const grass = [[], [], []];
    if (L.grass) { const o = {}, n = Math.round(3400 * Q.grass); for (let q = 0; q < n; q++) { const d = c * CHUNK + r() * CHUNK, side = r() < 0.5 ? -1 : 1, t = r(), off0 = 0.35 + Math.pow(t, 1.6) * 24, v = Math.floor(r() * 3), s = (0.45 + r() * 0.85) * (off0 < 2 ? 0.7 : 1), rot = r() * 6.28; world.at(d, o); const off = side * (o.w * 1.22 + off0); if (Math.abs(o.k) * Math.abs(off) > 0.8 && Math.sign(o.k) === side) continue; const x = o.x + Math.cos(o.h) * off, z = o.z + Math.sin(o.h) * off; if (fbm2(x / 9, z / 9, 2) < -0.34 + (off0 < 1.6 ? 0.18 : 0)) continue; const y = world.height(x, z, list, out); if (out.d < out.w * 1.2 + 0.3 || y < world.water + 0.15) continue; grass[v].push(...M4.compose(P.set(x, y - 0.03, z), qt.setFromEuler(E.set(0, rot, 0)), S.set(s * 1.3, s, s * 1.3)).elements); } }
    scene.add(obj); return { obj, stones: new Float32Array(stones), grass: grass.map(a => new Float32Array(a)) };
  }
  const postG = new THREE.BoxGeometry(0.08, 0.95, 0.12); let grassKey = '';
  function updateRoad(d, max) {
    const a = Math.max(0, Math.floor((d - BEHIND) / CHUNK)), b = Math.min(Math.ceil(stage.length / CHUNK) - 1, Math.floor((d + Math.min(AHEAD, Q.view)) / CHUNK)); let made = 0;
    for (const [k, c] of chunks) if (k < a || k > b) { scene.remove(c.obj); c.obj.traverse(o => { if (o.geometry && o.geometry !== postG) o.geometry.dispose(); }); chunks.delete(k); }
    for (let k = a; k <= b && made < max; k++) if (!chunks.has(k)) { chunks.set(k, buildChunk(k)); made++; }
    const g0 = Math.max(a, Math.floor((d - 18) / CHUNK)), g1 = Math.min(b, g0 + 4), key = g0 + ':' + g1 + ':' + [...Array(g1 - g0 + 1)].map((_, i) => +chunks.has(g0 + i)).join('');
    if (key !== grassKey) { grassKey = key; [...grassI, stoneI].forEach((m, v) => { if (!m) return; let n = 0; for (let k = g0; k <= g1; k++) { const s = m === stoneI ? chunks.get(k)?.stones : chunks.get(k)?.grass[v]; if (!s) continue; const take = Math.min(s.length, (m.instanceMatrix.count - n) * 16); m.instanceMatrix.array.set(take === s.length ? s : s.subarray(0, take), n * 16); n += take / 16; } m.count = n; upload(m); }); }
  }

  /* ---------- horizon ridge, water ---------- */
  { const pos = [], colr = [], idx = [], n = 160; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, r = 1500, h = 40 + L.relief * (2.2 + 2.6 * Math.abs(fbm2(Math.cos(a) * 3 + world.seed, Math.sin(a) * 3, 4))), c = col(L.ground, 0.55); pos.push(Math.cos(a) * r, -160, Math.sin(a) * r, Math.cos(a) * r * 1.12, h, Math.sin(a) * r * 1.12); colr.push(c.r, c.g, c.b, c.r, c.g, c.b); if (i < n) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); g.setIndex(idx); g.computeVertexNormals(); var ridge = new THREE.Mesh(g, R(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), { noise: 0.3, normal: 0, roughness: 0, scale: 0.05 })); ridge.frustumCulled = false; scene.add(ridge); }
  let lake = null;
  if (L.lake) { lake = new THREE.Mesh(new THREE.PlaneGeometry(1500, 1500), new THREE.MeshStandardMaterial({ color: L.ice ? 0xb8cad6 : 0x2f6f86, roughness: 0.4 })); lake.rotation.x = -Math.PI / 2; lake.position.y = world.water; scene.add(lake); }

  /* ---------- cars ---------- */
  const mc = player.machine || {}, car = buildCar({ col: mc.col, col2: mc.col2, num: (player.entry && player.entry.num) || player.num || 1, dirt: L.dirt, dirty: tarmac ? 0.12 : snowy ? 0.3 : 0.55, night }); scene.add(car);
  const ghost = buildCar({ ghost: true }); ghost.visible = false; ghost.traverse(o => { o.layers.set(NO_REFLECT); }); scene.add(ghost);
  // soft contact shadow, so the car sits on the road in any light
  { const g = new THREE.PlaneGeometry(2.7, 5.2).rotateX(-Math.PI / 2), m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, vertexShader: 'varying vec2 v; void main(){ v = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 v; void main(){ vec2 q = max(abs(v) - vec2(0.52, 0.66), 0.0) / vec2(0.48, 0.34); float a = 1.0 - clamp(length(q), 0.0, 1.0); gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * 0.72); }' })); m.position.y = 0.02; m.layers.set(NO_REFLECT); car.add(m); }
  const anchor = new THREE.Object3D(); anchor.position.y = 0.87; car.add(anchor); const shadowTarget = new THREE.Object3D(); scene.add(shadowTarget);
  const spots = []; if (night) { const l = new THREE.SpotLight(0xfff0d4, 2600, 170, 0.50, 0.75, 1.75); l.position.set(0, 0.9, -2.1); l.target.position.set(0, -0.6, -30); car.add(l, l.target); spots.push(l); }

  const fog = clamp((1 - (weather.vis ?? 1)) * 0.020, 0, 0.014), wet0 = weather.rain || 0;
  const preset = night ? 'night' : (wet0 > 0.2 || (weather.vis ?? 1) < 0.62) ? 'overcast' : L.preset;
  const fx = createRealism({ renderer, scene, camera, sun, preset, quality, shadowTarget, shadowExtent: 46, aoRadius: 1.0, autoScale: !window.__apexNoScale, water: lake, waterOptions: L.ice ? { color: 0x8fa9ba, ripple: 0.05 } : { color: rally.id === 'safari' ? 0x3a3220 : 0x0d2624, ripple: 0.42 },
    emitterColor: snowy ? 0xeef4f8 : wet0 > 0.3 ? 0x8a8580 : L.dirt, emitterOpacity: tarmac ? 0.05 : snowy ? 0.34 : 0.30, emitterCount: quality === 'low' ? 260 : 700,
    particles: snowy ? { count: 1500, box: 24, size: 0.05, color: 0xffffff, wind: [0.9, -1.1, 0.4], opacity: 0.8 } : { count: 500, box: 24, size: 0.028, color: 0xffe6c0 } });
  const baseHaze = fx.options.haze ?? { golden: 0.0027, noon: 0.0015, overcast: 0.0040, winter: 0.0038, night: 0.0035 }[preset]; fx.options.haze = baseHaze + fog;
  scene.getObjectByName('realism-particles').traverse(o => o.layers.set(NO_REFLECT)); fx.refresh(); [groundM, roadM, lineM, armcoM].forEach(fx.patch); fx.setFocus(anchor, new V3(1.25, 0.80, 2.35));

  /* rain: streaks that follow the camera */
  const RN = 1400, rp = new Float32Array(RN * 6), re = new Float32Array(RN * 2); { const r = rng(5); for (let i = 0; i < RN; i++) { const x = r() * 22, y = r() * 14, z = r() * 22; rp.set([x, y, z, x, y, z], i * 6); re[i * 2 + 1] = 1; } }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); rg.setAttribute('aEnd', new THREE.BufferAttribute(re, 1));
  const rainM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uA: { value: 0 }, uV: { value: new V3() }, uC: { value: night ? 0.25 : 0.9 } }, vertexShader: `attribute float aEnd; uniform float uT; uniform vec3 uV; varying float vA; void main(){ vec3 b = vec3(22.0, 14.0, 22.0), p = mod(position + vec3(0.8, -11.0, 0.3) * uT - cameraPosition + b * 0.5, b) - b * 0.5; vec3 w = p + cameraPosition - (vec3(0.8, -11.0, 0.3) - uV) * aEnd * 0.028; vA = (1.0 - aEnd) * smoothstep(0.4, 2.0, length(p)); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`, fragmentShader: `uniform float uA, uC; varying float vA; void main(){ gl_FragColor = vec4(vec3(0.78, 0.86, 0.95) * uC, vA * uA); }` });
  const rain = new THREE.LineSegments(rg, rainM); rain.frustumCulled = false; rain.layers.set(NO_REFLECT); scene.add(rain);

  /* ---------- per frame ---------- */
  const c0 = {}, c1 = {}, c2 = {}, look = new V3(), eye = new V3(), vel = new V3(), state = { lat: 0, yaw: 0, roll: 0, pitch: 0, last: null, dust: 0, spd: 0, time: 0, prev: new V3() };
  const place = (o, d, off, yaw, res) => { world.at(d, res); o.position.set(res.x + Math.cos(res.h) * off, res.y + 0.055 - off * clamp(res.k * 5.5, -0.07, 0.07), res.z + Math.sin(res.h) * off); o.rotation.set(Math.atan(res.g), -(res.h + yaw), -clamp(res.k * 5.5, -0.07, 0.07), 'YXZ'); };
  function update(sim, r, dt, cam) {
    const d = clamp(r.dist, 0, stage.length), jump = state.last === null || Math.abs(d - state.last) > 260, ds = state.last === null ? 0 : d - state.last; state.last = d; state.time += dt;
    const spd = r.stopFor > 0 ? 0 : r.speed, k = world.at(d + 6, c1).k, ease = q => jump ? 1 : 1 - Math.exp(-dt * q);
    // racing line: wide on the way in, tight at the apex, always inside the ruts
    const ahead = world.at(d + 38, c2).k, room = Math.max(0.2, world.at(d, c0).w - 1.35), wantLat = clamp(k * 70 - ahead * 28, -1, 1) * room;
    state.lat += (wantLat - state.lat) * ease(3.2); const slide = tarmac ? 2.4 : snowy ? 6.5 : 5.4; state.yaw += (clamp(k * spd * spd * 0.0026 * slide, -0.42, 0.42) - state.yaw) * ease(4);
    state.roll += (clamp(k * spd * spd * 0.0042, -0.06, 0.06) - state.roll) * ease(5); state.pitch += (clamp((state.spd - spd) * 0.5 / Math.max(dt, 0.016) * 0.0016, -0.03, 0.045) - state.pitch) * ease(4); const braking = spd < state.spd - 0.02; state.spd = spd;
    place(car, d, state.lat, state.yaw, c0);
    const u = car.userData, moving = Math.min(1, spd / 12), bump = (n) => noise2(d * 0.35 + n, 3.3) * moving * (0.008 + stage.def.rough * 0.022);
    u.body.position.y = bump(0); u.body.rotation.set(state.pitch + bump(20) * 0.35, 0, state.roll + bump(40) * 0.4); u.wheels.forEach((w, i) => { w.spin.rotation.x -= Math.min(ds, 0.9) / u.radius; w.hub.position.y = u.radius + bump(60 + i * 9) * 0.8; if (w.front) w.hub.rotation.y = clamp(-k * 2.7 + state.yaw * 0.85, -0.5, 0.5); }); u.brakes.forEach(b => { b.material.emissiveIntensity = braking ? 7 : 1.5; });
    // dust or spray off the rear wheels, one puff per stretch of road
    if (ds > 0 && ds < 60) { state.dust += ds; const every = 0.55, max = quality === 'low' ? 3 : 7; let n = 0; while (state.dust > every && n < max) { const back = (n / max) * ds, side = (n + Math.floor(d)) % 2 ? 0.72 : -0.72; world.at(d - back, c2); P.set(c2.x + Math.cos(c2.h) * (state.lat + side) - Math.sin(c2.h) * 1.9, c2.y + 0.22, c2.z + Math.sin(c2.h) * (state.lat + side) + Math.cos(c2.h) * 1.9); vel.set(Math.sin(c2.h) * spd * 0.28 + (Math.random() - 0.5) * 2.2, 0.9 + Math.random() * 1.5, -Math.cos(c2.h) * spd * 0.28 + (Math.random() - 0.5) * 2.2); if (spd > 5) fx.emit(P, vel, 0.9 + Math.random() * 0.8 + spd * 0.016, 0.9 + Math.random() * 1.1); state.dust -= Math.max(every, ds / max); n++; } if (n >= max) state.dust = 0; }

    // camera
    const shake = moving * (0.4 + stage.def.rough);
    if (cam === 'bonnet') { car.updateMatrixWorld(true); eye.set(0, 1.20, -0.52).applyMatrix4(u.body.matrixWorld); world.at(d + 16, c1); look.set(c1.x + Math.cos(c1.h) * state.lat * 0.5, c1.y + 1.0, c1.z + Math.sin(c1.h) * state.lat * 0.5); camera.up.set(0, 1, 0); }
    else { const back = 6.6 + spd * 0.022, over = stage.length > d ? 11 : 8; world.at(Math.max(0, d - back), c1); const gone = Math.max(0, back - d), off = state.lat * 0.55; eye.set(c1.x + Math.cos(c1.h) * off - Math.sin(c1.h) * gone, Math.max(c1.y, c0.y - 0.6) + 2.15 + noise2(state.time * 7, 1) * 0.014 * shake, c1.z + Math.sin(c1.h) * off + Math.cos(c1.h) * gone);
      world.at(d + over, c2); look.set(lerp(c0.x, c2.x, 0.55), lerp(c0.y, c2.y, 0.5) + 1.05, lerp(c0.z, c2.z, 0.55)); }
    camera.position.copy(eye); camera.lookAt(look); camera.fov = lerp(cam === 'bonnet' ? 62 : 52, cam === 'bonnet' ? 72 : 62, clamp(spd / 50, 0, 1)); camera.rotateZ(-k * spd * 0.055); camera.updateProjectionMatrix();
    shadowTarget.position.set(lerp(c0.x, look.x, 1.6), c0.y, lerp(c0.z, look.z, 1.6)); ridge.position.set(eye.x, 0, eye.z); if (lake) { lake.position.x = eye.x; lake.position.z = eye.z; const w = scene.getObjectByName('realism-water'); if (w) w.position.copy(lake.position); }

    // ghost of the stage leader, same rule as the flat view
    ghost.visible = false; if (sim && !r.finished && r.samples && sim.bestAt) { const m = Math.max(1, Math.min(r.marker - 1, r.samples.length - 1)), gap = (r.samples[m] >= 0 && sim.bestAt[m] >= 0) ? r.samples[m] - sim.bestAt[m] : 0; if (gap > 0.4 && gap < 22 && d + gap * Math.max(12, spd) < stage.length) { ghost.visible = true; place(ghost, d + gap * Math.max(12, spd), 0, 0, c2); } }

    // weather can change mid-stage
    const wet = clamp(sim ? sim.rain : wet0, 0, 1), vis = sim ? sim.visibility : 1; rainM.uniforms.uA.value = snowy ? 0 : smooth(wet, 0.12, 0.8) * 0.5; rainM.uniforms.uT.value = state.time; vel.copy(camera.position).sub(state.prev).divideScalar(Math.max(dt, 1e-3)); if (vel.length() > 45) vel.setLength(45); if (jump) vel.set(0, 0, 0); rainM.uniforms.uV.value.copy(vel); state.prev.copy(camera.position); rain.visible = rainM.uniforms.uA.value > 0.01;
    if (!snowy) { roadM.roughness = lerp(tarmac ? 0.82 : 0.95, tarmac ? 0.16 : 0.34, smooth(wet, 0.1, 0.8)); roadM.color.setScalar(1 - 0.42 * smooth(wet, 0.05, 0.6)); groundM.color.setScalar(1 - 0.25 * wet); }
    const haze = baseHaze + clamp((1 - vis) * 0.020, 0, 0.014); if (Math.abs(haze - fx.options.haze) > 0.0002) { fx.options.haze = lerp(fx.options.haze, haze, Math.min(1, dt)); fx.refresh(); }
    return jump;
  }
  let first = true;
  function draw(sim, r, dt, cam) {
    const jump = update(sim, r, dt, cam) || first; first = false; updateTiles(camera.position.x, camera.position.z, jump ? 1e9 : 3); updateRoad(state.last, jump ? 99 : 2); fillPlants(camera.position.x, camera.position.z); fx.render(Math.max(dt, 1 / 240));
  }
  function resize() { const w = Math.max(320, canvas.clientWidth), h = Math.max(200, canvas.clientHeight); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); fx.resize(); }
  function dispose() { fx.dispose(); scene.traverse(o => { o.geometry?.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m?.map?.dispose(); m?.dispose?.(); }); }); renderer.dispose(); renderer.forceContextLoss(); }
  return { draw, resize, dispose, fx, renderer, scene, camera, world, size: () => [canvas.clientWidth, canvas.clientHeight] };
}

/* ================================================================
   TAKE OVER THE FLAT VIEW
   ================================================================ */
(() => {
  if (typeof ONBOARD === 'undefined') return;
  const probe = document.createElement('canvas'), gl = probe.getContext('webgl2'); if (!gl) return; gl.getExtension('WEBGL_lose_context')?.loseContext();
  const flat = { init: ONBOARD.init, draw: ONBOARD.draw, resize: ONBOARD.resize }, store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
  const phone = matchMedia('(pointer:coarse)').matches, LEVELS = ['high', 'medium', 'low', 'flat'];
  let level = LEVELS.includes(store('apex.gfx')) ? store('apex.gfx') : phone ? 'low' : 'medium', cam = store('apex.cam') === 'bonnet' ? 'bonnet' : 'chase', view = null, args = null, cx = null, warm = 0;
  const toggle = document.querySelector('.view-toggle'), btn = (id, fn) => { const b = document.createElement('button'); b.id = id; b.className = 'v3'; b.onclick = () => { fn(); label(); try { AUDIO.sfx.click(); } catch {} }; toggle.appendChild(b); return b; };
  const bCam = btn('btn-cam', () => { cam = cam === 'chase' ? 'bonnet' : 'chase'; store('apex.cam', cam); });
  const bGfx = btn('btn-gfx', () => { level = LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length]; store('apex.gfx', level); if (args) start(); });
  const label = () => { bCam.textContent = cam === 'chase' ? 'CHASE' : 'BONNET'; bCam.style.display = level === 'flat' ? 'none' : ''; bGfx.textContent = 'GFX ' + { high: 'HIGH', medium: 'MED', low: 'LOW', flat: 'CLASSIC' }[level]; }; label();
  document.addEventListener('keydown', e => { if (e.key.toLowerCase() === 'b' && document.querySelector('#screen-live').classList.contains('active')) bCam.click(); });

  function stop() { cancelAnimationFrame(warm); if (view) { view.dispose(); view = null; } document.querySelector('#onboard3d')?.remove(); }
  function start() {
    stop(); const [canvas, stage, rally] = args; if (level === 'flat') { flat.init(canvas, stage, rally); return; }
    const c = document.createElement('canvas'); c.id = 'onboard3d'; canvas.before(c); cx = canvas.getContext('2d');
    try {
      const S = APP.S, sim = S.sim, me = sim.player; view = createView(c, stage, rally, me, sim.weather, level); label2(canvas); window.APEX3D = view;
      // the game does not draw during the countdown, so the start line is drawn here
      const wait = () => { if (view && S.countdown > 0 && S.view === 'onboard') { fit(canvas); view.draw(sim, me, 1 / 60, cam); warm = requestAnimationFrame(wait); } }; if (!window.__apexManual) warm = requestAnimationFrame(wait);
    } catch (err) { console.warn('3D view unavailable, using the classic view:', err); level = 'flat'; label(); stop(); flat.init(canvas, stage, rally); }
  }
  let W = 0, H = 0, dpr = 1;
  function label2(canvas) { dpr = Math.min(2, devicePixelRatio || 1); W = Math.max(320, canvas.clientWidth); H = Math.max(200, canvas.clientHeight); canvas.width = W * dpr; canvas.height = H * dpr; }
  function fit(canvas) { if (canvas.clientWidth && (canvas.clientWidth !== W || canvas.clientHeight !== H)) { label2(canvas); view.resize(); } }
  ONBOARD.init = (canvas, stage, rally) => { args = [canvas, stage, rally]; start(); };
  ONBOARD.resize = () => { if (level === 'flat' || !view) return args ? flat.resize() : undefined; label2(args[0]); view.resize(); };
  ONBOARD.draw = (sim, r, dt) => {
    if (level === 'flat' || !view) return flat.draw(sim, r, dt); if (!r) return; fit(args[0]); view.draw(sim, r, dt, cam);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, H);
    if (r.stopFor > 0 || r.retired) { cx.fillStyle = 'rgba(6,9,13,.55)'; cx.fillRect(0, 0, W, H); cx.fillStyle = '#ff6b2c'; cx.textAlign = 'center'; cx.font = '600 ' + Math.round(W / 26) + 'px "Segoe UI",sans-serif'; cx.fillText(r.retired ? 'RALLY OVER — ' + String(r.retireReason || '').toUpperCase() : (r.stopReason || 'STOPPED').toUpperCase(), W / 2, H / 2); if (!r.retired) { cx.fillStyle = '#e6eef6'; cx.font = '600 ' + Math.round(W / 34) + 'px ui-monospace,monospace'; cx.fillText(r.stopFor.toFixed(1) + 's', W / 2, H / 2 + H * 0.08); } }
  };
})();
