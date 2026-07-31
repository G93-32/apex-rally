/* ============================================================
   onboard.js : pseudo-3D onboard camera.
   The road ahead is projected straight from the same segment data
   the simulation drives on, so what you see is what you are timed on.
   ============================================================ */

const ONBOARD = (() => {

  const DS   = 8;      // strip length, metres
  const N    = 108;    // strips drawn
  const CAMH = 1.15;   // camera height, metres
  const DEPTH= 1.55;   // ~68 degree field of view

  let cv = null, cx = null, W = 0, H = 0, dpr = 1;
  let stage = null, rally = null, rnd = null, elevSeed = 0;
  let camX = 0, roll = 0, bounce = 0, bounceV = 0, dust = 0, sky = null;

  function init(canvas, st, ra) {
    cv = canvas; cx = canvas.getContext('2d');
    stage = st; rally = ra;
    elevSeed = st.seed;
    camX = 0; roll = 0; bounce = 0; bounceV = 0; dust = 0;
    resize();
  }

  function resize() {
    if (!cv) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(320, cv.clientWidth || Math.round(cv.getBoundingClientRect().width));
    H = Math.max(200, cv.clientHeight || Math.round(cv.getBoundingClientRect().height));
    cv.width = W * dpr; cv.height = H * dpr;
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sky = null;
  }

  /* ---- deterministic scenery hash ---- */
  function h(n) {
    let x = Math.sin(n * 127.1 + elevSeed * 0.017) * 43758.5453;
    return x - Math.floor(x);
  }

  /* road elevation in metres at stage distance d */
  function elevAt(d) {
    const j = stage.def.jumps;
    return Math.sin(d * 0.0031 + elevSeed * 0.001) * (5 + j * 9)
         + Math.sin(d * 0.0121 + 1.7) * (1.6 + j * 4.2)
         + Math.sin(d * 0.041 + 4.1) * (0.25 + stage.def.rough * 0.75);
  }

  /* curvature (radians per metre) at stage distance d */
  function curveAt(d) {
    if (d < 0) d = 0;
    if (d > stage.length) d = stage.length;
    const i = STAGE.segAt(stage, d);
    const s = stage.segs[i];
    if (!s || !s.len) return 0;
    return (s.angle || 0) / s.len;
  }

  function halfWidthAt(d) {
    const i = STAGE.segAt(stage, d);
    const s = stage.segs[i];
    const narrow = stage.def.narrow;
    let w = 3.9 - narrow * 1.5;
    if (s && s.haz === 'narrows') w *= 0.72;
    if (s && s.haz === 'bridge') w *= 0.82;
    return w;
  }

  function skyGrad(weather) {
    const g = cx.createLinearGradient(0, 0, 0, H * 0.56);
    if (weather.night)        { g.addColorStop(0, '#070c16'); g.addColorStop(1, '#16233a'); }
    else if (weather.rain > 0.6) { g.addColorStop(0, '#2b3440'); g.addColorStop(1, '#5a6773'); }
    else if (weather.vis < 0.6)  { g.addColorStop(0, '#5c6672'); g.addColorStop(1, '#98a4ae'); }
    else if (weather.key === 'snowf' || rally.surface === 'snow') { g.addColorStop(0, '#5c7891'); g.addColorStop(1, '#c3d6e4'); }
    else if (weather.rain > 0.2) { g.addColorStop(0, '#41525f'); g.addColorStop(1, '#8c9aa5'); }
    else if (rally.id === 'safari' || rally.id === 'sardinia') { g.addColorStop(0, '#1f5f9c'); g.addColorStop(1, '#e6c98d'); }
    else { g.addColorStop(0, '#1c4b7a'); g.addColorStop(1, '#a9c6dc'); }
    return g;
  }

  const GROUND = {
    gravel: ['#3d4a2a', '#33401f'],
    tarmac: ['#2e3a2c', '#26311f'],
    snow:   ['#dbe8f2', '#c6d8e6']
  };
  const ROADC = {
    gravel: ['#9b8560', '#8e7854'],
    tarmac: ['#4a4f57', '#42474e'],
    snow:   ['#e9f1f7', '#dde8f1']
  };

  /* ------------------------------------------------------------------ */
  function draw(sim, r, dt) {
    if (!cx || !r) return;
    if (cv.clientWidth !== W || cv.clientHeight !== H) resize();
    const st = stage, w = sim ? { night: sim.weather.night, rain: sim.rain, vis: sim.visibility, key: sim.weather.key } : { rain: 0, vis: 1 };
    const surf = st.surf;
    const spd = r.speed;
    const d0 = r.dist;

    /* camera reactions */
    const curNow = curveAt(d0);
    const lat = -curNow * spd * spd * 0.030;
    camX += (Math.max(-2.4, Math.min(2.4, lat)) - camX) * Math.min(1, dt * 3.2);
    roll += ((-curNow * spd * 0.55) - roll) * Math.min(1, dt * 4);
    bounceV += (h(Math.floor(d0 / 3)) - 0.5) * (0.5 + st.def.rough * 2.6) * (spd / 42) * dt * 60;
    bounceV *= 0.86; bounce += bounceV * dt; bounce *= 0.90;
    dust += ((surf === 'gravel' ? Math.min(1, spd / 32) : 0) - dust) * Math.min(1, dt * 2);

    const horizon = H * 0.47 + bounce * 6;

    /* ---------- sky ---------- */
    if (!sky) sky = skyGrad(w);
    cx.save();
    cx.translate(W / 2, H / 2); cx.rotate(roll * 0.012); cx.translate(-W / 2, -H / 2);

    cx.fillStyle = sky;
    cx.fillRect(-W * 0.3, -H * 0.3, W * 1.6, horizon + H * 0.3);

    // sun / moon
    if (w.vis > 0.7 && w.rain < 0.4) {
      const sx = W * 0.72, sy = horizon - H * 0.26;
      const gl = cx.createRadialGradient(sx, sy, 2, sx, sy, H * 0.30);
      gl.addColorStop(0, w.night ? 'rgba(200,220,255,.85)' : 'rgba(255,240,200,.95)');
      gl.addColorStop(1, 'rgba(255,240,200,0)');
      cx.fillStyle = gl; cx.beginPath(); cx.arc(sx, sy, H * 0.30, 0, 7); cx.fill();
    }

    /* distant ridge line */
    const ridge = rally.palette.ground;
    cx.fillStyle = w.night ? '#0d1420' : ridge;
    cx.globalAlpha = 0.55;
    cx.beginPath(); cx.moveTo(-40, horizon);
    for (let i = -40; i <= W + 40; i += 26) {
      const k = (i + d0 * 0.06) * 0.004;
      cx.lineTo(i, horizon - (Math.sin(k) * 0.5 + Math.sin(k * 2.7 + 1.2) * 0.32 + 0.9) * H * 0.085);
    }
    cx.lineTo(W + 40, horizon); cx.closePath(); cx.fill();
    cx.globalAlpha = 1;

    /* ---------- ground ---------- */
    const gc = GROUND[surf] || GROUND.gravel;
    const gg = cx.createLinearGradient(0, horizon, 0, H);
    gg.addColorStop(0, gc[1]); gg.addColorStop(1, gc[0]);
    cx.fillStyle = gg;
    cx.fillRect(-W * 0.3, horizon, W * 1.6, H + H * 0.3);

    /* ---------- project the road ---------- */
    const pts = [];
    let head = 0, fwd = 0, latOff = 0;
    const e0 = elevAt(d0);
    for (let i = 0; i <= N; i++) {
      const d = d0 + i * DS;
      const sc = DEPTH / Math.max(6.5, fwd + 6.5);
      const y = horizon - (elevAt(d) - e0 - CAMH) * sc * (W / 2);
      const x = W / 2 + (latOff - camX) * sc * (W / 2);
      pts.push({ x, y, sc, hw: halfWidthAt(d) * sc * (W / 2), d, fwd });
      const c = curveAt(d) * DS;
      latOff += Math.sin(head) * DS;
      fwd    += Math.cos(head) * DS;
      head   += c;
    }

    /* ---------- road surface, far to near ---------- */
    const rc = ROADC[surf] || ROADC.gravel;
    for (let i = N - 1; i >= 0; i--) {
      const a = pts[i], b = pts[i + 1];
      if (b.fwd < 1) continue;
      const band = Math.floor((a.d) / 11) % 2;
      cx.fillStyle = band ? rc[0] : rc[1];
      cx.beginPath();
      cx.moveTo(a.x - a.hw, a.y); cx.lineTo(a.x + a.hw, a.y);
      cx.lineTo(b.x + b.hw, b.y); cx.lineTo(b.x - b.hw, b.y);
      cx.closePath(); cx.fill();

      // verge
      cx.fillStyle = band ? (surf === 'snow' ? '#a9c4d8' : '#6d6a4b') : (surf === 'snow' ? '#9cb9cf' : '#5e5b3f');
      const vw = a.hw * 0.20, vwb = b.hw * 0.20;
      cx.beginPath();
      cx.moveTo(a.x - a.hw - vw, a.y); cx.lineTo(a.x - a.hw, a.y);
      cx.lineTo(b.x - b.hw, b.y); cx.lineTo(b.x - b.hw - vwb, b.y);
      cx.closePath(); cx.fill();
      cx.beginPath();
      cx.moveTo(a.x + a.hw + vw, a.y); cx.lineTo(a.x + a.hw, a.y);
      cx.lineTo(b.x + b.hw, b.y); cx.lineTo(b.x + b.hw + vwb, b.y);
      cx.closePath(); cx.fill();

      // ruts / centre line
      if (a.sc > 0.010) {
        if (surf === 'tarmac' && band) {
          cx.fillStyle = 'rgba(220,220,210,.35)';
          cx.fillRect(a.x - a.hw * 0.03, a.y, Math.max(1, a.hw * 0.06), Math.max(1, b.y - a.y));
        } else if (surf !== 'tarmac') {
          cx.fillStyle = 'rgba(0,0,0,.10)';
          cx.fillRect(a.x - a.hw * 0.55, a.y, Math.max(1, a.hw * 0.14), Math.max(1, b.y - a.y));
          cx.fillRect(a.x + a.hw * 0.41, a.y, Math.max(1, a.hw * 0.14), Math.max(1, b.y - a.y));
        }
      }
    }

    /* ---------- scenery ---------- */
    for (let i = N - 1; i >= 2; i--) {
      const p = pts[i];
      if (p.fwd < 6 || p.sc < 0.004) continue;
      const idx = Math.floor(p.d / DS);
      const rv = h(idx);
      if (rv > 0.34) continue;
      const side = h(idx * 3.3) < 0.5 ? -1 : 1;
      const off = p.hw * (1.35 + h(idx * 7.7) * 1.6);
      const x = p.x + side * off, y = p.y;
      const s = p.sc * (W / 2);
      drawProp(x, y, s, idx, w, surf);
    }

    /* ---------- ghost of the stage leader ---------- */
    if (sim && !r.finished) {
      const m = Math.max(1, Math.min(r.marker - 1, r.samples.length - 1));
      const gap = (r.samples[m] >= 0 && sim.bestAt[m] >= 0) ? r.samples[m] - sim.bestAt[m] : 0;
      if (gap > 0.4 && gap < 22) {
        const ahead = gap * Math.max(12, spd);
        const gi = Math.min(N - 2, Math.max(1, Math.round(ahead / DS)));
        const p = pts[gi];
        if (p && p.sc > 0.006) drawCar(p.x, p.y, p.sc * (W / 2), 'rgba(215,255,62,.30)', true);
      }
    }

    /* ---------- dust / spray behind and around ---------- */
    if (dust > 0.05 || w.rain > 0.3) {
      const a = dust * 0.30 + w.rain * 0.12;
      const g2 = cx.createLinearGradient(0, H * 0.62, 0, H);
      g2.addColorStop(0, `rgba(${surf === 'snow' ? '235,244,250' : '198,176,138'},0)`);
      g2.addColorStop(1, `rgba(${surf === 'snow' ? '235,244,250' : '198,176,138'},${a.toFixed(3)})`);
      cx.fillStyle = g2; cx.fillRect(0, H * 0.62, W, H * 0.38);
    }

    /* ---------- fog / haze ---------- */
    if (w.vis < 0.95) {
      const f = cx.createLinearGradient(0, horizon - H * 0.16, 0, horizon + H * 0.30);
      const alpha = (1 - w.vis) * 1.15;
      f.addColorStop(0, `rgba(190,205,215,${Math.min(0.95, alpha).toFixed(3)})`);
      f.addColorStop(1, 'rgba(190,205,215,0)');
      cx.fillStyle = f; cx.fillRect(0, horizon - H * 0.16, W, H * 0.5);
    }
    cx.restore();

    /* ---------- weather particles (screen space) ---------- */
    if (w.rain > 0.15) {
      cx.strokeStyle = `rgba(200,225,245,${(0.20 + w.rain * 0.30).toFixed(2)})`;
      cx.lineWidth = 1.1;
      const n = Math.round(60 * w.rain);
      const t = (performance.now() / 1000);
      for (let i = 0; i < n; i++) {
        const x = ((h(i) * 1.7 + t * (0.5 + h(i * 2) * 0.6)) % 1) * W;
        const y = ((h(i * 3.1) + t * (1.4 + spd / 60)) % 1) * H;
        const len = 9 + spd * 0.22;
        cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x - 3, y + len); cx.stroke();
      }
    }
    if (surf === 'snow' && (w.key === 'snowf' || w.rain > 0.1)) {
      cx.fillStyle = 'rgba(255,255,255,.75)';
      const t = performance.now() / 1000;
      for (let i = 0; i < 70; i++) {
        const x = ((h(i * 5.3) + t * 0.05 + Math.sin(t + i) * 0.02) % 1) * W;
        const y = ((h(i * 9.1) + t * (0.16 + spd / 900)) % 1) * H;
        cx.fillRect(x, y, 2, 2);
      }
    }

    /* ---------- speed streaks ---------- */
    if (spd > 33) {
      const a = Math.min(0.30, (spd - 33) / 90);
      cx.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      cx.lineWidth = 1;
      for (let i = 0; i < 12; i++) {
        const ang = h(i * 13.7) * Math.PI * 2;
        const rad = H * (0.30 + h(i * 4.4) * 0.5);
        const x1 = W / 2 + Math.cos(ang) * rad, y1 = horizon + Math.sin(ang) * rad * 0.7;
        cx.beginPath(); cx.moveTo(x1, y1);
        cx.lineTo(W / 2 + Math.cos(ang) * (rad + 60 + spd), horizon + Math.sin(ang) * (rad + 60 + spd) * 0.7);
        cx.stroke();
      }
    }

    /* ---------- cockpit ---------- */
    drawCockpit(r, horizon);

    /* ---------- stopped overlay ---------- */
    if (r.stopFor > 0 || r.retired) {
      cx.fillStyle = 'rgba(6,9,13,.55)'; cx.fillRect(0, 0, W, H);
      cx.fillStyle = '#ff6b2c';
      cx.font = '600 ' + Math.round(W / 26) + 'px "Segoe UI",sans-serif';
      cx.textAlign = 'center';
      cx.fillText(r.retired ? 'RALLY OVER — ' + r.retireReason.toUpperCase() : (r.stopReason || 'STOPPED').toUpperCase(), W / 2, H / 2);
      if (!r.retired) {
        cx.fillStyle = '#e6eef6';
        cx.font = '600 ' + Math.round(W / 34) + 'px ui-monospace,monospace';
        cx.fillText(r.stopFor.toFixed(1) + 's', W / 2, H / 2 + H * 0.08);
      }
      cx.textAlign = 'left';
    }
  }

  /* ---- roadside furniture ---- */
  function drawProp(x, y, s, idx, w, surf) {
    const kind = rally.id;
    const t = h(idx * 11.3);
    const snowy = surf === 'snow';
    if (snowy) {
      // snow bank
      cx.fillStyle = '#eef6fc';
      cx.beginPath(); cx.ellipse(x, y, s * 2.4, s * 1.1, 0, Math.PI, 0); cx.fill();
      if (t < 0.5) { cx.fillStyle = '#1d2a1f'; treeShape(x, y, s * (0.9 + t)); }
      return;
    }
    if (kind === 'sardinia' || kind === 'safari') {
      if (t < 0.45) { // rocks
        cx.fillStyle = '#6b6252';
        cx.beginPath(); cx.moveTo(x - s * 0.9, y); cx.lineTo(x - s * 0.3, y - s * 1.2);
        cx.lineTo(x + s * 0.6, y - s * 0.7); cx.lineTo(x + s * 1.0, y); cx.closePath(); cx.fill();
      } else { // scrub / acacia
        cx.fillStyle = '#4a5b32';
        cx.beginPath(); cx.ellipse(x, y - s * 2.0, s * 1.9, s * 0.75, 0, 0, 7); cx.fill();
        cx.fillStyle = '#3a2f22'; cx.fillRect(x - s * 0.14, y - s * 2.0, s * 0.28, s * 2.0);
      }
      return;
    }
    if (kind === 'montecarlo' || kind === 'japan') {
      if (t < 0.5) { // armco
        cx.fillStyle = '#9aa4ad'; cx.fillRect(x - s * 1.6, y - s * 1.0, s * 3.2, s * 0.34);
        cx.fillStyle = '#5b656e'; cx.fillRect(x - s * 0.12, y - s * 1.0, s * 0.24, s * 1.0);
      } else {
        cx.fillStyle = '#2b3b2a'; treeShape(x, y, s);
      }
      return;
    }
    // forest by default
    cx.fillStyle = t < 0.2 ? '#243a24' : '#1f3320';
    treeShape(x, y, s * (0.85 + t * 0.9));
    if (t > 0.94) { // spectators
      cx.fillStyle = '#d94f3d';
      cx.beginPath(); cx.arc(x + s * 1.2, y - s * 1.4, s * 0.35, 0, 7); cx.fill();
      cx.fillRect(x + s * 1.0, y - s * 1.2, s * 0.42, s * 1.2);
    }
  }

  function treeShape(x, y, s) {
    cx.beginPath();
    cx.moveTo(x, y - s * 7.5);
    cx.lineTo(x + s * 1.5, y - s * 0.4);
    cx.lineTo(x - s * 1.5, y - s * 0.4);
    cx.closePath(); cx.fill();
    cx.fillRect(x - s * 0.18, y - s * 0.9, s * 0.36, s * 0.9);
  }

  function drawCar(x, y, s, col, ghost) {
    cx.save();
    cx.globalAlpha = ghost ? 0.55 : 1;
    cx.fillStyle = col;
    cx.fillRect(x - s * 0.95, y - s * 1.45, s * 1.9, s * 1.15);
    cx.fillRect(x - s * 0.78, y - s * 2.05, s * 1.56, s * 0.65);
    cx.fillStyle = 'rgba(10,14,20,.6)';
    cx.fillRect(x - s * 0.62, y - s * 1.98, s * 1.24, s * 0.45);
    cx.restore();
  }

  /* ---- bonnet, pillars, mirrors ---- */
  function drawCockpit(r, horizon) {
    const col = (r.machine && r.machine.col) || '#d7ff3e';
    const col2 = (r.machine && r.machine.col2) || '#ffffff';
    const bh = H * 0.19;
    const g = cx.createLinearGradient(0, H - bh, 0, H);
    g.addColorStop(0, shade(col, -0.28));
    g.addColorStop(0.35, col);
    g.addColorStop(1, shade(col, -0.5));
    cx.fillStyle = g;
    cx.beginPath();
    cx.moveTo(-W * 0.06, H);
    cx.lineTo(W * 0.10, H - bh);
    cx.quadraticCurveTo(W * 0.5, H - bh * 1.28, W * 0.90, H - bh);
    cx.lineTo(W * 1.06, H);
    cx.closePath(); cx.fill();

    // bonnet stripe + vents
    cx.fillStyle = col2; cx.globalAlpha = .75;
    cx.fillRect(W * 0.47, H - bh * 1.16, W * 0.06, bh * 1.2);
    cx.globalAlpha = 1;
    cx.fillStyle = 'rgba(0,0,0,.45)';
    cx.fillRect(W * 0.30, H - bh * 0.86, W * 0.12, bh * 0.13);
    cx.fillRect(W * 0.58, H - bh * 0.86, W * 0.12, bh * 0.13);

    // windscreen band + A-pillars
    cx.fillStyle = 'rgba(10,14,20,.94)';
    cx.beginPath();
    cx.moveTo(0, 0); cx.lineTo(W * 0.085, 0); cx.lineTo(W * 0.028, H - bh * 0.6); cx.lineTo(0, H - bh * 0.6); cx.closePath(); cx.fill();
    cx.beginPath();
    cx.moveTo(W, 0); cx.lineTo(W * 0.915, 0); cx.lineTo(W * 0.972, H - bh * 0.6); cx.lineTo(W, H - bh * 0.6); cx.closePath(); cx.fill();
    cx.fillRect(0, 0, W, H * 0.028);

    // door mirrors, seen just inside the pillars
    cx.fillStyle = shade(col, -0.42);
    [[W * 0.045, 1], [W * 0.955, -1]].forEach(([x, s]) => {
      cx.beginPath();
      cx.moveTo(x, H * 0.585); cx.lineTo(x + s * W * 0.055, H * 0.60);
      cx.lineTo(x + s * W * 0.055, H * 0.655); cx.lineTo(x, H * 0.675);
      cx.closePath(); cx.fill();
    });

    // screen grime / rain smear
    cx.fillStyle = 'rgba(255,255,255,.028)';
    cx.beginPath(); cx.ellipse(W * 0.5, H * 0.30, W * 0.42, H * 0.22, 0, 0, 7); cx.fill();
  }

  function shade(hex, amt) {
    const c = hex.replace('#', '');
    const n = parseInt(c.length === 3 ? c.split('').map(x => x + x).join('') : c, 16);
    let R = (n >> 16) & 255, G = (n >> 8) & 255, B = n & 255;
    if (amt < 0) { R *= (1 + amt); G *= (1 + amt); B *= (1 + amt); }
    else { R += (255 - R) * amt; G += (255 - G) * amt; B += (255 - B) * amt; }
    return `rgb(${R | 0},${G | 0},${B | 0})`;
  }

  return { init, draw, resize };
})();
