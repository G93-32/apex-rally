/* car.js : a rally car built in code. Forward is -Z, wheels touch y = 0, units are metres.
   The shape is generic on purpose; colours and number come from the entry list. */
import * as THREE from 'three';

function loft(stations, section, colorAt, alpha = 1) {
  const pos = [], col = [], idx = [], m = section(stations[0]).length;
  stations.forEach((s, i) => section(s).forEach(([x, y]) => { pos.push(x, y, s.z); const c = colorAt(x, y, s.z); col.push(c.r, c.g, c.b, alpha); }));
  for (let i = 0; i < stations.length - 1; i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + 1, c = a + m, d = c + 1; idx.push(a, b, c, b, d, c); }
  const cap = (i, flip) => { const o = pos.length / 3, sec = section(stations[i]); let cx = 0, cy = 0; sec.forEach(p => { cx += p[0]; cy += p[1]; }); cx /= m; cy /= m;
    [[cx, cy], ...sec].forEach(([x, y]) => { pos.push(x, y, stations[i].z); const c = colorAt(x, y, stations[i].z); col.push(c.r, c.g, c.b, alpha); });
    for (let j = 1; j < m; j++) flip ? idx.push(o, o + j, o + j + 1) : idx.push(o, o + j + 1, o + j); };
  cap(0, false); cap(stations.length - 1, true);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

function numberTexture(num, bg, fg) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 128, 128); x.strokeStyle = fg; x.lineWidth = 6; x.strokeRect(5, 5, 118, 118);
  x.fillStyle = fg; x.font = '800 84px "Segoe UI",Arial,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(num), 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function buildCar({ col = '#e02020', col2 = '#ffffff', num = 1, dirt = 0x8a6a48, dirty = 0.5, night = false, ghost = false } = {}) {
  const car = new THREE.Group(), body = new THREE.Group(); car.add(body);
  const C1 = new THREE.Color(col), C2 = new THREE.Color(col2), D = new THREE.Color(dirt), R = r => ({ space: 'object', ...r });
  const std = (o, r) => Object.assign(new THREE.MeshStandardMaterial(o), { userData: { realism: R(r) } });
  const paint = Object.assign(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12 }), { userData: { realism: R({ noise: 0.16, normal: 0.0, roughness: 0.25 }) } });
  const black = std({ color: 0x15171a, roughness: 0.65 }, { noise: 0.3, normal: 0.12, roughness: 0.4 });
  const glass = std({ color: 0x0a0e12, roughness: 0.10, metalness: 0.2 }, { noise: 0, normal: 0, roughness: 0.10 });
  const metal = std({ color: 0xb9bec4, roughness: 0.32, metalness: 0.9 }, { noise: 0.2, normal: 0.05, roughness: 0.3 });
  const rubber = std({ color: 0x17171a, roughness: 0.92 }, { noise: 0.5, normal: 0.5, roughness: 0.2 });
  const gold = std({ color: 0xe4e6e8, roughness: 0.4, metalness: 0.5 }, { noise: 0.3, normal: 0.05, roughness: 0.3 });
  const mats = [paint, black, glass, metal, rubber, gold];
  if (ghost) { const g = new THREE.MeshBasicMaterial({ color: 0xd7ff3e, transparent: true, opacity: 0.22, depthWrite: false }); mats.fill(g); }
  const [P, B, G, M, T, W] = mats;
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, to = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = !ghost; m.receiveShadow = !ghost; to.add(m); return m; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const dirtyBox = (w, h, d, c) => { const g = box(w, h, d), n = g.attributes.position.count, a = []; for (let i = 0; i < n; i++) a.push(c.r, c.g, c.b, 0); g.setAttribute('color', new THREE.Float32BufferAttribute(a, 4)); return g; };

  // livery and road dirt are drawn in the shader, so edges stay sharp at any distance
  if (!ghost) paint.onBeforeCompile = sh => {
    sh.uniforms.cSecond = { value: C2 }; sh.uniforms.cDirt = { value: D }; sh.uniforms.cDirty = { value: dirty };
    sh.fragmentShader = sh.fragmentShader.replace('#include <clearcoat_pars_fragment>', '#include <clearcoat_pars_fragment>\nuniform vec3 cSecond, cDirt; uniform float cDirty; float cEdge(float d){ float w = fwidth(d) + 0.0015; return smoothstep(-w, w, d); }')
      .replace('#include <metalnessmap_fragment>', `
        if (vColor.a > 0.5) {
          vec3 q = vRPos; float side = cEdge(abs(q.x) - 0.60), l1 = 0.36 + (q.z + 2.0) * 0.075 + 0.05 * sin(q.z * 1.3), swoosh = cEdge(q.y - l1) * (1.0 - cEdge(q.y - l1 - 0.10 - (q.z + 2.0) * 0.055)) * side;
          float thin = cEdge(q.y - l1 + 0.05) * (1.0 - cEdge(q.y - l1 + 0.028)) * side, top = (1.0 - side) * cEdge(q.y - 0.66) * (cEdge(abs(q.x) - 0.09) * (1.0 - cEdge(abs(q.x) - 0.25)));
          diffuseColor.rgb = mix(diffuseColor.rgb, cSecond, clamp(swoosh + thin + top, 0.0, 1.0));
          float grimeN = (rMid.a - 0.5) * 1.1 + (rFine.b - 0.5) * 0.9, wheel = exp(-pow(length(vec2(q.z + 1.28, q.y - 0.33)) - 0.42, 2.0) * 14.0) + exp(-pow(length(vec2(q.z - 1.27, q.y - 0.33)) - 0.42, 2.0) * 14.0);
          float grime = clamp((1.0 - smoothstep(0.18, 0.82, q.y + grimeN * 0.35)) + 0.35 * wheel * side + 0.95 * smoothstep(1.55, 1.9, q.z) * (0.7 + grimeN), 0.0, 1.0) * cDirty;
          diffuseColor.rgb = mix(diffuseColor.rgb, cDirt * (0.85 + grimeN * 0.4), grime * 0.86); roughnessFactor = mix(roughnessFactor, 0.95, grime);
        }
        #include <metalnessmap_fragment>`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nif (vColor.a > 0.5) material.clearcoat *= 1.0 - 0.8 * cDirty * smoothstep(0.9, 0.3, vRPos.y);');
  };
  const paintAt = () => C1.clone();
  const S = (z, w, sill, belt, crown) => ({ z, w, sill, belt, crown });
  const lower = [S(-2.04, 0.66, 0.30, 0.52, 0.02), S(-1.98, 0.80, 0.24, 0.62, 0.03), S(-1.80, 0.88, 0.21, 0.70, 0.04), S(-1.35, 0.92, 0.21, 0.79, 0.05), S(-0.85, 0.92, 0.21, 0.88, 0.05), S(-0.30, 0.91, 0.21, 0.92, 0.03), S(0.6, 0.91, 0.21, 0.95, 0.03), S(1.25, 0.93, 0.23, 0.98, 0.03), S(1.70, 0.90, 0.27, 0.97, 0.03), S(1.90, 0.84, 0.31, 0.92, 0.02), S(1.97, 0.74, 0.36, 0.80, 0.01)];
  add(loft(lower, s => {
    const h = s.belt - s.sill, r = [[s.w * 0.90, s.sill], [s.w * 0.985, s.sill + h * 0.12], [s.w, s.sill + h * 0.38], [s.w * 0.985, s.sill + h * 0.66], [s.w * 0.955, s.sill + h * 0.88], [s.w * 0.90, s.belt], [s.w * 0.62, s.belt + s.crown * 0.7], [s.w * 0.22, s.belt + s.crown], [0, s.belt + s.crown]];
    return [...r, ...r.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
  }, paintAt), P);
  add(box(1.62, 0.1, 3.6), B, 0, 0.21, 0);

  // cabin: dark glass, painted roof and pillars
  const cab = [S(-0.86, 0.76, 0.86, 0.90, 0), S(-0.16, 0.66, 0.86, 1.40, 0.02), S(0.35, 0.655, 0.86, 1.435, 0.025), S(1.12, 0.64, 0.86, 1.40, 0.02), S(1.70, 0.68, 0.86, 1.02, 0.01)];
  const cabSec = s => { const r = [[0.80, s.sill], [0.80 - 0.02 - (s.belt - 0.9) * 0.10, s.sill + (s.belt - s.sill) * 0.35], [s.w + 0.02, s.sill + (s.belt - s.sill) * 0.9], [s.w - 0.05, s.belt], [0, s.belt + s.crown]]; return [...r, ...r.slice(0, -1).reverse().map(([x, y]) => [-x, y])]; };
  add(loft(cab, cabSec, () => new THREE.Color(1, 1, 1)), G);
  const roof = [S(-0.20, 0.655, 1.36, 1.402, 0.022), S(0.35, 0.665, 1.385, 1.447, 0.026), S(1.16, 0.65, 1.35, 1.408, 0.022)];
  add(loft(roof, s => { const r = [[s.w + 0.035, s.sill], [s.w + 0.02, s.belt - 0.012], [s.w - 0.06, s.belt + 0.008], [0, s.belt + s.crown]]; return [...r, ...r.slice(0, -1).reverse().map(([x, y]) => [-x, y])]; }, (x, y, z) => (Math.abs(x) < 0.2 ? C2 : C1).clone()), P);
  const bar = (a, b, w, mat = P) => { const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), L = va.distanceTo(vb), m = add(dirtyBox(w, w * 0.6, L, C1), mat); m.position.copy(va).lerp(vb, 0.5); m.lookAt(vb); return m; };
  for (const s of [-1, 1]) {
    bar([s * 0.80, 0.90, -0.84], [s * 0.675, 1.385, -0.18], 0.065); bar([s * 0.80, 0.93, 0.42], [s * 0.685, 1.39, 0.40], 0.085); bar([s * 0.80, 0.98, 1.60], [s * 0.665, 1.37, 1.12], 0.15);
    add(box(0.15, 0.10, 0.09), B, s * 0.93, 1.0, -0.62); add(dirtyBox(0.12, 0.105, 0.05, C2), P, s * 0.93, 1.0, -0.67);
    // number panels
    if (!ghost) { const t = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), std({ map: numberTexture(num, '#f4f4f0', '#111'), roughness: 0.5 }, { noise: 0.1, normal: 0, roughness: 0.1 })); t.position.set(s * 0.922, 0.66, 0.02); t.rotation.y = s * Math.PI / 2; body.add(t); }
    // lamps
    const hl = std({ color: 0xdfe8f0, roughness: 0.08, metalness: 0.4, emissive: night ? 0xfff2d8 : 0x9fb4c8, emissiveIntensity: night ? 9 : 0.25 }, { noise: 0, normal: 0, roughness: 0 });
    add(box(0.34, 0.12, 0.10), ghost ? P : hl, s * 0.60, 0.60, -1.955, -0.35, s * 0.35, 0);
    const tl = std({ color: 0x7a0a08, roughness: 0.2, emissive: 0xff1a10, emissiveIntensity: 1.6 }, { noise: 0, normal: 0, roughness: 0 });
    add(box(0.30, 0.17, 0.10), B, s * 0.66, 0.80, 1.925, 0.10, s * 0.22, 0); const lamp = add(box(0.23, 0.035, 0.03), ghost ? P : tl, s * 0.665, 0.835, 1.975, 0.10, s * 0.22, 0); add(box(0.23, 0.035, 0.03), ghost ? P : tl, s * 0.665, 0.765, 1.985, 0.10, s * 0.22, 0); (car.userData.brakes ||= []).push(lamp);
    // mudflaps, wing plates
    add(box(0.24, 0.20, 0.02), B, s * 0.76, 0.27, 1.70, 0.1, 0, 0); add(box(0.30, 0.22, 0.02), B, s * 0.76, 0.22, -0.88, 0.1, 0, 0);
    add(dirtyBox(0.03, 0.30, 0.46, C2), P, s * 0.74, 1.40, 1.62); add(box(0.04, 0.28, 0.10), B, s * 0.42, 1.24, 1.52, -0.25);
  }
  add(box(1.46, 0.035, 0.30), B, 0, 1.50, 1.64, -0.18); add(box(1.46, 0.03, 0.18), B, 0, 1.36, 1.56, -0.22);            // rear wing
  add(dirtyBox(0.34, 0.09, 0.40, C1), P, 0, 1.485, 0.06, 0.05); add(box(0.28, 0.06, 0.03), B, 0, 1.49, -0.145);              // roof scoop
  add(box(1.20, 0.18, 0.08), B, 0, 0.40, -2.03); add(box(1.62, 0.05, 0.34), B, 0, 0.215, -1.93); add(box(0.9, 0.05, 0.03), M, 0, 0.55, -2.045); // nose, splitter
  add(box(1.08, 0.055, 0.06), B, 0, 0.80, 1.95, 0.1); add(box(1.24, 0.20, 0.10), B, 0, 0.37, 1.955); add(box(0.05, 0.12, 0.02), ghost ? P : std({ color: 0xc01515, roughness: 0.7 }, { noise: 0.4, normal: 0, roughness: 0.2 }), -0.5, 0.36, 2.02); add(box(0.9, 0.012, 0.02), B, 0, 0.955, 1.90); for (let i = -2; i <= 2; i++) add(box(0.02, 0.17, 0.24), B, i * 0.2, 0.28, 1.95);              // diffuser
  add(new THREE.CylinderGeometry(0.055, 0.055, 0.2, 12), M, 0.36, 0.33, 2.0, Math.PI / 2); add(box(0.46, 0.11, 0.02), ghost ? P : std({ color: 0xe8e8e0, roughness: 0.5 }, { noise: 0.5, normal: 0, roughness: 0.2 }), 0, 0.62, 1.985, 0.05);
  for (const x of [-0.28, 0.28]) add(box(0.26, 0.012, 0.18), B, x, 0.885, -1.18, 0.17);                                        // bonnet vents
  if (night && !ghost) { const pod = std({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 11 }, { noise: 0, normal: 0, roughness: 0 }); add(box(1.1, 0.24, 0.12), B, 0, 0.74, -2.0); for (const x of [-0.4, -0.14, 0.14, 0.4]) add(new THREE.CylinderGeometry(0.095, 0.095, 0.05, 16), pod, x, 0.75, -2.075, Math.PI / 2); }

  if (!ghost) { // crew number on the rear window, aerial on the roof
    const t = add(new THREE.PlaneGeometry(0.24, 0.2), std({ map: numberTexture(num, '#f4f4f0', '#111'), roughness: 0.4 }, { noise: 0, normal: 0, roughness: 0 }), 0.18, 1.205, 1.462, -0.97); t.castShadow = false;
    add(new THREE.CylinderGeometry(0.006, 0.004, 0.42, 5), B, 0.3, 1.62, 0.75, -0.35);
  }
  // wheels
  const RAD = 0.325, tyreProfile = [[0.205, -0.115], [0.29, -0.118], [0.318, -0.10], [RAD, -0.06], [RAD, 0.06], [0.318, 0.10], [0.29, 0.118], [0.205, 0.115]].map(([r, y]) => new THREE.Vector2(r, y));
  const tyreG = new THREE.LatheGeometry(tyreProfile, 28).rotateZ(Math.PI / 2), rimG = new THREE.CylinderGeometry(0.205, 0.205, 0.17, 24, 1, true).rotateZ(Math.PI / 2), arch = new THREE.CylinderGeometry(0.40, 0.40, 0.30, 28).rotateZ(Math.PI / 2);
  const flareG = new THREE.TorusGeometry(0.405, 0.042, 8, 20, Math.PI * 1.06).rotateY(Math.PI / 2); { const a = []; for (let i = 0; i < flareG.attributes.position.count; i++) { const c = C1.clone().lerp(D, dirty * 0.55); a.push(c.r, c.g, c.b, 0); } flareG.setAttribute('color', new THREE.Float32BufferAttribute(a, 4)); }
  const wheels = [];
  for (const [x, z, front] of [[-0.80, -1.28, 1], [0.80, -1.28, 1], [-0.80, 1.27, 0], [0.80, 1.27, 0]]) {
    const s = Math.sign(x); if (!ghost) { add(arch, T, s * 0.775, 0.36, z); add(flareG, P, s * 0.905, 0.35, z, -0.09); }
    const hub = new THREE.Group(); hub.position.set(x + s * 0.035, RAD, z); car.add(hub); const spin = new THREE.Group(); hub.add(spin);
    add(tyreG, T, 0, 0, 0, 0, 0, 0, spin); if (!ghost) { add(rimG, B, 0, 0, 0, 0, 0, 0, spin); add(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 12).rotateZ(Math.PI / 2), M, 0, 0, 0, 0, 0, 0, spin); add(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 20).rotateZ(Math.PI / 2), M, -s * 0.03, 0, 0, 0, 0, 0, spin);
      for (let i = 0; i < 5; i++) { const g = new THREE.BoxGeometry(0.035, 0.175, 0.062); g.translate(s * 0.075, 0.112, 0); add(g, W, 0, 0, 0, i / 5 * Math.PI * 2, 0, 0, spin); } }
    wheels.push({ hub, spin, front });
  }
  Object.assign(car.userData, { body, wheels, radius: RAD });
  return car;
}
