/* ============================================================
   stage.js : deterministic stage generation
   Builds a segment list (the road), the pace notes that describe
   it, and a 2D polyline used for the live tracker map.
   ============================================================ */

const STAGE = (() => {

  /* ---- seeded PRNG so a stage is identical every time it is run ---- */
  function rngFrom(seed) {
    let a = seed >>> 0;
    return function () {
      a += 0x6D2B79F5;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /* ---- corner grammar ----------------------------------------------
     sev 1 = hairpin-tight … 6 = almost flat out
     Target speeds are km/h on dry gravel for a reference car.        */
  const SEV_SPEED = { 1: 44, 2: 58, 3: 76, 4: 98, 5: 124, 6: 152 };
  const SEV_ANGLE = { 1: 128, 2: 96, 3: 72, 4: 50, 5: 31, 6: 17 };
  const SEV_WORD  = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six' };

  const LINKS = ['into', 'and', 'then', 'tightens into', 'opens into'];
  const HAZARD = [
    { id:'crest',   txt:'over crest',        risk:1.35, speed:0.97 },
    { id:'jump',    txt:'big jump',          risk:1.55, speed:0.95 },
    { id:'bumpy',   txt:'bumpy',             risk:1.25, speed:0.96 },
    { id:'narrows', txt:'narrows',           risk:1.30, speed:0.94 },
    { id:'water',   txt:'water splash',      risk:1.40, speed:0.88 },
    { id:'rocks',   txt:'rocks inside',      risk:1.60, speed:0.93 },
    { id:'ruts',    txt:'deep ruts',         risk:1.30, speed:0.95 },
    { id:'bridge',  txt:'over bridge',       risk:1.20, speed:0.97 },
    { id:'junction',txt:'junction, keep in', risk:1.25, speed:0.90 },
    { id:'tunnel',  txt:'through tunnel',    risk:1.15, speed:0.98 },
    { id:'cut',     txt:'do not cut',        risk:1.45, speed:0.96 },
    { id:'dip',     txt:'into dip',          risk:1.28, speed:0.95 },
    { id:'off_camb',txt:'off camber',        risk:1.42, speed:0.93 },
    { id:'hangs',   txt:'long',              risk:1.10, speed:1.01 }
  ];

  /* ------------------------------------------------------------------ */
  function build(rally, stageDef, index) {
    const seed = hash(rally.id + '|' + stageDef.name + '|' + index);
    const rnd = rngFrom(seed);
    const c = stageDef;
    const totalM = Math.round(c.km * 1000);

    const segs = [];
    let dist = 0;
    let heading = -Math.PI / 2 + (rnd() - 0.5);

    // A stage is generated as alternating "flow" (fast, open) and
    // "technical" (tight, linked) sections so it reads like a real road.
    let mood = rnd() < 0.5 ? 'flow' : 'tech';
    let moodLeft = 900 + rnd() * 1800;

    while (dist < totalM) {
      if (moodLeft <= 0) {
        mood = mood === 'flow' ? 'tech' : 'flow';
        moodLeft = (mood === 'flow' ? 1100 : 700) + rnd() * (mood === 'flow' ? 2400 : 1400);
      }

      const twist = c.twist * (mood === 'tech' ? 1.25 : 0.70);
      const straightChance = Math.max(0.04, 0.42 - twist * 0.45) * (0.55 + c.speed * 0.7);

      let seg;
      if (rnd() < straightChance) {
        /* --- straight --- */
        const len = 90 + rnd() * (150 + c.speed * 520);
        seg = {
          kind: 'straight',
          len: len,
          sev: 7,
          dir: 0,
          angle: (rnd() - 0.5) * 0.22,
          base: 110 + c.speed * 80
        };
        seg.note = len > 700 ? 'Long straight ' + Math.round(len / 50) * 50
                 : len > 350 ? 'Straight ' + Math.round(len / 50) * 50
                 : 'Short straight';
      } else {
        /* --- corner --- */
        // severity clusters around how fast the road is, with a long tail
        // in both directions so every stage still has hairpins and flat-out kinks
        const centre = 1.8 + c.speed * 3.8 - (mood === 'tech' ? 0.55 : -0.25);
        const spread = (rnd() + rnd() + rnd() - 1.5) * 1.75;
        let sev = Math.round(centre + spread);
        if (sev < 1) sev = 1; if (sev > 6) sev = 6;

        const dir = rnd() < 0.5 ? -1 : 1;
        const lenBase = 45 + sev * 26 + rnd() * 70;
        const long = rnd() < 0.18;
        seg = {
          kind: 'corner',
          sev: sev,
          dir: dir,
          len: lenBase * (long ? 1.9 : 1),
          angle: (SEV_ANGLE[sev] * (long ? 1.45 : 1) * (0.82 + rnd() * 0.36)) * Math.PI / 180 * dir,
          base: SEV_SPEED[sev]
        };
        const dirWord = dir < 0 ? 'left' : 'right';
        seg.note = sev === 1 ? 'Hairpin ' + dirWord
                 : (long ? 'Long ' : '') + dirWord.charAt(0).toUpperCase() + dirWord.slice(1) + ' ' + sev;
        if (sev === 1) seg.note = 'Hairpin ' + dirWord;
      }

      /* --- hazards --- */
      const hazRoll = rnd();
      const jumpBias = c.jumps, roughBias = c.rough, narrowBias = c.narrow;
      let haz = null;
      if (hazRoll < 0.10 + jumpBias * 0.22 && seg.sev >= 5) haz = pick(rnd, ['crest', 'jump', 'crest']);
      else if (hazRoll < 0.20 + roughBias * 0.26) haz = pick(rnd, ['bumpy', 'ruts', 'rocks', 'dip']);
      else if (hazRoll < 0.28 + narrowBias * 0.20) haz = pick(rnd, ['narrows', 'cut', 'off_camb']);
      else if (hazRoll < 0.32) haz = pick(rnd, ['water', 'bridge', 'junction', 'tunnel']);

      if (haz) {
        const h = HAZARD.find(x => x.id === haz);
        seg.haz = h.id;
        seg.hazTxt = h.txt;
        seg.riskMul = h.risk;
        seg.base *= h.speed;
        seg.note += ' ' + h.txt;
      } else {
        seg.riskMul = 1;
      }

      seg.start = dist;
      dist += seg.len;
      seg.end = dist;
      moodLeft -= seg.len;
      segs.push(seg);
    }

    // trim the final segment to the exact stage length
    const last = segs[segs.length - 1];
    last.len -= (dist - totalM);
    last.end = totalM;
    if (last.len < 30) { segs.pop(); segs[segs.length - 1].end = totalM; segs[segs.length - 1].len = totalM - segs[segs.length - 1].start; }

    /* --- link consecutive corners in the notes ("left 4 into right 3") --- */
    for (let i = 0; i < segs.length - 1; i++) {
      const a = segs[i], b = segs[i + 1];
      if (a.kind === 'corner' && b.kind === 'corner' && a.len < 160 && !a.linked && !b.linked && rnd() < 0.45) {
        a.note = a.note + ' ' + pick(rnd, LINKS) + ' ' + b.note.toLowerCase();
        b.linked = true;
        b.note = '…' + b.note.toLowerCase();
      }
    }

    /* --- split points --- */
    const nSplits = totalM > 24000 ? 3 : totalM > 14000 ? 2 : 1;
    const splits = [];
    for (let i = 1; i <= nSplits; i++) splits.push(Math.round(totalM * i / (nSplits + 1)));

    /* --- geometry for the tracker map --- */
    const pts = [];
    let x = 0, y = 0, cum = 0;
    pts.push({ x, y, d: 0 });
    for (const s of segs) {
      const steps = Math.max(2, Math.round(s.len / 28));
      const dA = (s.angle || 0) / steps;
      const dL = s.len / steps;
      for (let i = 0; i < steps; i++) {
        heading += dA;
        x += Math.cos(heading) * dL;
        y += Math.sin(heading) * dL;
        cum += dL;
        pts.push({ x, y, d: cum, sev: s.sev });
      }
    }

    // normalise into a 1000 x 620 viewport with padding
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    const W = 1000, H = 620, PAD = 46;
    const sc = Math.min((W - PAD * 2) / Math.max(1, maxX - minX), (H - PAD * 2) / Math.max(1, maxY - minY));
    const ox = (W - (maxX - minX) * sc) / 2 - minX * sc;
    const oy = (H - (maxY - minY) * sc) / 2 - minY * sc;
    for (const p of pts) { p.x = p.x * sc + ox; p.y = p.y * sc + oy; }

    let path = 'M' + pts[0].x.toFixed(1) + ' ' + pts[0].y.toFixed(1);
    for (let i = 1; i < pts.length; i++) path += ' L' + pts[i].x.toFixed(1) + ' ' + pts[i].y.toFixed(1);

    /* --- average speed estimate, used for seeding sim expectations --- */
    let tSum = 0;
    for (const s of segs) tSum += s.len / (s.base / 3.6);

    return {
      name: c.name, km: c.km, length: totalM, def: c, rally: rally,
      surf: c.surf, index: index, power: !!c.power, blurbNote: c.note || '',
      segs, splits, pts, path, seed,
      refTime: tSum,
      viewBox: '0 0 ' + W + ' ' + H
    };
  }

  function pick(rnd, arr) { return arr[Math.floor(rnd() * arr.length)]; }

  /* point on the stage polyline at distance d (metres) */
  function pointAt(stage, d) {
    const pts = stage.pts;
    if (d <= 0) return pts[0];
    if (d >= stage.length) return pts[pts.length - 1];
    let lo = 0, hi = pts.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].d <= d) lo = mid; else hi = mid;
    }
    const a = pts[lo], b = pts[hi];
    const t = (d - a.d) / Math.max(0.001, b.d - a.d);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
             ang: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  /* index of the segment containing distance d */
  function segAt(stage, d) {
    const segs = stage.segs;
    let lo = 0, hi = segs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (segs[mid].end <= d) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  return { build, pointAt, segAt, rngFrom, hash };
})();
