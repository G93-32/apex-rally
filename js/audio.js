/* ============================================================
   audio.js : physically-modelled rally car audio.

   No samples, no network, nothing pre-recorded. Every sample is
   computed from the state of the car using a source–filter model:

   SOURCE  discrete combustion events scheduled on crank angle, in
           the real firing order, triggered with sub-sample accuracy
           so the event times do not quantise to the sample grid.
           Each event is a gas pressure pulse — 0.28 ms rise, 1–3 ms
           decay — plus a turbulent scavenging tail, which is the rasp.
           Timing and amplitude vary lognormally, cycle to cycle, by
           2% at full load and 50% on the overrun.

   FILTER  two damped waveguides that do NOT track engine speed:
           a header (0.55 m, 600 m/s exhaust gas) ringing at 273 Hz,
           and the main system (2.55 m, 450 m/s) ringing at 44 Hz.
           Engine harmonics sweep through these fixed formants as the
           revs rise, which is what a real pipe does, and is the single
           biggest difference between this and a synthesiser.

   Then a fixed cabin transfer function — the axial modes of a 2.4 m
   steel box — because you are sitting inside one.

   Per car, from the council's authenticity brief:
     · inline fives land on half-integer engine orders (2.5, 5, 7.5)
       and warble; fours land on even integers and hammer; the 6R4's
       V6 sits nearly an octave above both and buzzes
     · the quattro S1's Umluft recirculation sustains the turbo on a
       shut throttle and pops lazily — it does not machine-gun
     · the 037 and Delta S4 get crank-locked Roots supercharger whine,
       rigid and lag-free, and correspondingly little anti-lag
     · Rally1's signature is the restrictor choking, not the anti-lag,
       which the FIA quietened when it banned the fresh-air valve
     · straight-cut gearbox whine on three voices — constant mesh,
       selected pair, final drive — with runout sidebands, going
       naked the instant the driver lifts
   ============================================================ */

const AUDIO = (() => {

  /* ================================================================
     DSP CORE — shared verbatim by the worklet and the fallback
     ================================================================ */
  const DSP_SOURCE = `
function makeEngine(sr) {

  const TAU = Math.PI * 2;

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a += 0x6D2B79F5;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const FIRE_ORDER = {
    4: [0, 2, 3, 1],
    5: [0, 1, 3, 4, 2],
    6: [0, 4, 2, 5, 1, 3]
  };

  /* fractional-delay waveguide: negative feedback -> closed/open pipe,
     odd harmonics at (2k-1)*c/(4L) */
  function WG(n) {
    return { b: new Float32Array(n), m: n - 1, w: 0, z: 0 };
  }
  function wgStep(g, x, d, refl, damp) {
    const rp = g.w - d;
    const i0 = Math.floor(rp), fr = rp - i0;
    const a = g.b[i0 & g.m], b = g.b[(i0 + 1) & g.m];
    const y = a + fr * (b - a);
    g.z += damp * (y - g.z);
    g.b[g.w] = x - refl * g.z;
    g.w = (g.w + 1) & g.m;
    return g.z;
  }

  function svf() { return { lo: 0, bp: 0 }; }
  function svfRun(s, x, f, q) {
    s.lo += f * s.bp;
    s.bp += f * (x - s.lo - q * s.bp);
    return s.bp;
  }

  const st = {
    /* ---- controls ---- */
    rpm: 950, rpmT: 950, thr: 0.15, thrT: 0.15,
    spd: 0, spdT: 0, slip: 0, slipT: 0, gear: 1,
    overrun: 0, stopped: 0, surface: 0, rate: 1,

    /* ---- voice ---- */
    cyl: 4, odd: false, redline: 7500, idle: 1100,
    turboAmt: 0.9, umluft: 0, alagAmt: 0.45, alagSize: 1, scOrder: 0, scAmt: 0,
    restrict: 0, intakeF: 380, intakeQ: 0.55, intakeAmt: 0.6,
    whineAmt: 0.6, meshZ: 23, gearZ: [17, 20, 23, 26, 29, 31],
    bright: 1, mech: 1, wg1Len: 0.55, wg2Len: 2.55, surge: 0,
    shiftMs: 0.06, seed: 12345, trim: 1,

    /* ---- combustion ---- */
    crank: 0, prevCrank: 0, sA: 0, sD: 0, nz1: 0, nzEnv: 0,
    cylGain: new Float32Array(8), cylPhase: new Float32Array(8),
    cylRunner: new Float32Array(8), order: [0, 2, 3, 1],

    /* ---- anti-lag ---- */
    pendAt: new Int32Array(192), pendAmp: new Float32Array(192),
    pHead: 0, pTail: 0, samp: 0,
    bA: 0, bD: 0, bNz: 0, surgeT: 0, duck: 1,

    /* ---- turbo ---- */
    shaft: 0.18, boost: 0, massFlow: 0, bov: 0, drift: 0, driftT: 0,

    /* ---- resonators ---- */
    wg1: WG(256), wg2: WG(1024),
    intake: svf(), restr: svf(), scrub: svf(), stoneR: svf(), windR: svf(),
    hpX: 0, hpY: 0,

    /* ---- oscillators ---- */
    scPh: 0, tPh: 0, mPh: 0, gPh: 0, fPh: 0, mShaft: 0, gShaft: 0, fShaft: 0,
    treadPh: 0, turbLp: 0, roadLp: 0, roadLp2: 0, windLp: 0, stone: 0, stud: 0,

    /* ---- body ---- */
    shift: 0, clunk: 0, ring: 0, ringS: svf(), thump: 0, thumpF: 60,
    thumpPh: 0, settle: 0, limPh: 0, out1: 0
  };

  let rnd = rng(st.seed);
  function gauss() { return (rnd() + rnd() + rnd() + rnd() + rnd() + rnd() - 3) * 0.7071; }

  function rebuild() {
    rnd = rng(st.seed);
    st.order = FIRE_ORDER[st.cyl] || FIRE_ORDER[4];
    for (let i = 0; i < st.cyl; i++) {
      st.cylGain[i] = 1 + gauss() * 0.045;
      st.cylRunner[i] = (0.00009 + rnd() * 0.00033) * sr;
    }
    /* crank angle of each firing, in revolutions of a 2-rev cycle */
    for (let k = 0; k < st.cyl; k++) {
      const c = st.order[k];
      let ang = k * (2 / st.cyl);
      if (st.odd && st.cyl === 6) ang = (k % 2 ? (k - 1) * 0.5 + 0.25 : k * 0.5) * (2 / 3);
      st.cylPhase[c] = ang + gauss() * 0.0031;      /* +-1.1 crank degrees */
    }
    st.wg1.b.fill(0); st.wg2.b.fill(0);
  }
  rebuild();

  function setVoice(v) {
    for (const k in v) if (k in st) st[k] = v[k];
    rebuild();
  }
  function setState(s) {
    if (s.rpm !== undefined) st.rpmT = s.rpm;
    if (s.thr !== undefined) st.thrT = Math.max(0, Math.min(1, s.thr));
    if (s.spd !== undefined) st.spdT = s.spd;
    if (s.slip !== undefined) st.slipT = s.slip;
    if (s.gear !== undefined) st.gear = s.gear;
    if (s.surface !== undefined) st.surface = s.surface;
    if (s.stopped !== undefined) st.stopped = s.stopped ? 1 : 0;
    if (s.rate !== undefined) st.rate = s.rate;
  }
  function bang(kind, amt) {
    amt = amt === undefined ? 1 : amt;
    if (kind === 'shift') {
      st.shift = st.shiftMs; st.clunk = 0.8 * amt; st.ring = 0.5 * amt;
      /* a flat-shift ignition cut with the throttle still open: short,
         loud and dense rather than the lazy overrun crackle */
      const n = 3 + (rnd() * 5) | 0;
      for (let j = 0; j < n; j++)
        push(st.samp + ((0.004 + rnd() * 0.09) * sr) | 0,
             (0.35 + rnd() * 1.1) * st.alagSize * Math.min(1, st.alagAmt * 2.4) * amt);
    } else if (kind === 'land') {
      st.thump = 1.3 * amt; st.thumpF = 24 + rnd() * 34;
      st.clunk = 0.9 * amt; st.ring = 0.9 * amt; st.settle = 0.5 * amt;
    } else if (kind === 'hit') {
      st.thump = 1.7 * amt; st.thumpF = 44 + rnd() * 60;
      st.clunk = 1.4 * amt; st.ring = 1.3 * amt;
    } else if (kind === 'bump') { st.clunk = 0.3 * amt; st.ring = 0.22 * amt; }
  }

  function push(at, amp) {
    const nx = (st.pHead + 1) % st.pendAt.length;
    if (nx === st.pTail) return;
    st.pendAt[st.pHead] = at; st.pendAmp[st.pHead] = amp;
    st.pHead = nx;
  }

  /* ---------------------------------------------------------------- */
  function render(out, n) {
    const inv = 1 / sr;

    for (let i = 0; i < n; i++) {
      st.samp++;

      /* ---- controls, with a hard slew limit on rpm so that running the
         simulation at 20x cannot produce a zipper ---- */
      const maxUp = 11000 * inv, maxDn = 18000 * inv;
      const dr = st.rpmT - st.rpm;
      st.rpm += dr > 0 ? Math.min(dr * 0.0016 + maxUp * 0.02, maxUp) : Math.max(dr * 0.0016 - maxDn * 0.02, -maxDn);
      st.thr += (st.thrT - st.thr) * 0.0011;    /* ~20 ms, a real pedal */
      st.spd += (st.spdT - st.spd) * 0.0012;
      st.slip += (st.slipT - st.slip) * 0.0009;

      const rpm = st.rpm, rev = rpm / st.redline;
      const shifting = st.shift > 0;
      if (shifting) st.shift -= inv;
      const thr = shifting ? 0 : st.thr;

      /* overrun with hysteresis — 30 ms to arrive, 120 ms to leave */
      const wantOver = thr < 0.15 ? 1 : (thr > 0.35 ? 0 : st.overrun);
      st.overrun += (wantOver - st.overrun) * (wantOver > st.overrun ? 0.0011 : 0.00028);

      /* ---- turbo shaft speed: its own state, with real lag ---- */
      const spinT = 0.18 + 0.82 * (0.30 * rev + 0.70 * thr * Math.pow(Math.max(0, rev), 0.6));
      const alagI = st.alagAmt;
      const tauUp = (0.42 + 0.36 * st.turboAmt) * (1 - 0.72 * alagI);
      const tauDn = ((1.2 + 0.6 * st.turboAmt) * (1 - 0.80 * alagI)) * (st.umluft ? 6 : 1);
      st.shaft += (spinT - st.shaft) * inv / (spinT > st.shaft ? tauUp : tauDn);
      st.boost = st.turboAmt * st.shaft * st.shaft;
      st.massFlow += (rev * (0.22 + thr * 0.78) * (1 + st.boost * 0.8) - st.massFlow) * 0.002;

      /* ---- combustion events on crank angle ---- */
      st.prevCrank = st.crank;
      st.crank += rpm / 60 * inv;
      if (st.crank >= 2) { st.crank -= 2; st.prevCrank -= 2; }

      let exc = 0;
      for (let c = 0; c < st.cyl; c++) {
        const phi = st.cylPhase[c];
        if (phi > st.prevCrank && phi <= st.crank) {
          /* sub-sample position of the event inside this sample */
          const f = Math.max(0, Math.min(0.999, (st.crank - phi) / Math.max(1e-9, st.crank - st.prevCrank)));

          const over = st.overrun;
          const cov = 0.022 + 0.11 * (1 - thr) + 0.42 * over;
          const misfire = over * 0.30 + (rpm < st.idle * 1.3 ? 0.005 : 0);
          if (rnd() > misfire) {
            let amp = (0.10 + thr * 0.78 + st.boost * 0.30 + st.scAmt * thr * 0.26) * st.cylGain[c];
            amp *= Math.exp(gauss() * cov);
            amp *= (1 - over * 0.55);            /* the note hollows out under ALS */

            const tauA = 0.00028;
            const tauD = 0.0011 + 0.0022 * (1 - rev);
            const kA = Math.exp(-1 / (tauA * sr)), kD = Math.exp(-1 / (tauD * sr));
            const r = tauA / tauD;
            const norm = 1 / (Math.pow(r, r / (1 - r)) - Math.pow(r, 1 / (1 - r)));
            st.sA += amp * norm * Math.pow(kA, 1 - f);
            st.sD += amp * norm * Math.pow(kD, 1 - f);
            st.nzEnv += amp * (0.18 + 0.10 * thr);
            st.kA = kA; st.kD = kD;
          }

          /* ---- anti-lag: this charge may ignite late, in the header ---- */
          if (alagI > 0.01 && rev > 0.22 && !st.stopped) {
            const p = alagI * (0.015 + 0.105 * st.overrun) * (0.55 + 0.45 * rev);
            if (rnd() < p) {
              /* 6-58 ms later, decorrelated from the firing rhythm — that
                 decorrelation is what stops it sounding like a drum machine */
              const dly = 0.006 + 0.052 * Math.pow(rnd(), 2.2);
              const at = st.samp + ((dly * sr) | 0);
              /* lognormal, so the occasional one is 15 dB above the rest */
              const a = Math.min(4, 0.30 * st.alagSize * Math.exp(0.85 * gauss()));
              push(at, a);
              if (a > 0.55) {                     /* a big one drags a cluster behind it */
                const k = 2 + (rnd() * 7) | 0;
                for (let j = 0; j < k; j++)
                  push(at + ((0.008 + rnd() * 0.085) * sr) | 0,
                       (0.04 + rnd() * 0.18) * st.alagSize);
              }
            }
          }
        }
      }

      /* pulse envelopes. The scavenging tail is 1.4 ms, not 1.4 s — it is
         the rasp on each pulse, not a noise bed underneath the engine. */
      st.sA *= (st.kA || 0.94); st.sD *= (st.kD || 0.99);
      st.nzEnv *= 0.9852;
      st.nz1 += (Math.random() * 2 - 1 - st.nz1) * 0.45;
      const burn = ((st.sD - st.sA) + st.nz1 * st.nzEnv * 1.1) * 0.30;

      /* ---- fire any anti-lag events due now ---- */
      while (st.pTail !== st.pHead && st.pendAt[st.pTail] <= st.samp) {
        const a = st.pendAmp[st.pTail];
        st.pTail = (st.pTail + 1) % st.pendAt.length;
        st.bA += a; st.bD += a; st.bNz += a * 0.7;
        if (a > 1.5) st.duck = 0.62;              /* ears duck on a big one */
      }
      /* 1.4 ms rise, 22 ms fall — a crack, not a swell */
      st.bA *= 0.98523; st.bD *= 0.99905; st.bNz *= 0.9930;
      const crack = (st.bD - st.bA) * 1.55 + st.nz1 * st.bNz * 0.45;
      st.duck += (1 - st.duck) * 0.00025;

      /* ---- exhaust: header, then the main system ---- */
      const c1 = 600 + 60 * alagI * st.overrun;   /* hotter gas under anti-lag */
      const d1 = Math.min(250, st.wg1Len * 2 / c1 * sr);
      const d2 = Math.min(1020, st.wg2Len * 2 / 450 * sr);
      const w1 = wgStep(st.wg1, burn * 0.9 + crack * 0.85, d1, 0.58, 0.279);
      const w2 = wgStep(st.wg2, w1 * 0.8 + crack * 0.5, d2, 0.86, 0.0994);
      let exh = w1 * 0.55 + w2 * 0.45;
      st.hpY = 0.99673 * (st.hpY + exh - st.hpX); st.hpX = exh;
      exh = st.hpY;

      const nz = Math.random() * 2 - 1;

      /* ---- induction ---- */
      /* compressor surge — the "stututu" of a Group B car with the
         throttle shut and the gate held closed */
      if (st.surge > 0.02 && thr < 0.2 && st.boost > 0.5) st.surgeT = 0.30;
      if (st.surgeT > 0) st.surgeT -= inv;
      const flutter = st.surgeT > 0
        ? (0.15 + 0.85 * (Math.sin(st.samp * TAU * 34 * inv) > 0 ? 1 : 0)) : 1;

      const honk = svfRun(st.intake, nz, st.intakeF / sr * 2.4, st.intakeQ);
      const intake = honk * st.intakeAmt * (0.12 + thr * 0.88) * (0.30 + rev * 0.60) * 0.50 * flutter;

      /* restrictor: a 35 mm hole passing everything the engine wants */
      let scream = 0;
      if (st.restrict > 0.02) {
        const rf = 1500 + st.massFlow * 3500;
        const b = svfRun(st.restr, nz, Math.min(0.62, rf / sr * 2.2), 0.15);
        const choke = Math.pow(Math.max(0, st.massFlow - 0.45) / 0.55, 2);
        scream = b * st.restrict * (0.16 + choke * 1.9) * 0.20;
      }

      /* Roots blower: locked to the crank, no state, no lag */
      let blower = 0;
      if (st.scAmt > 0.02) {
        st.scPh += rpm / 60 * st.scOrder * inv; if (st.scPh > 1) st.scPh -= 1;
        const p = st.scPh * TAU;
        blower = (Math.sin(p) + 0.62 * Math.sin(p * 2) + 0.40 * Math.sin(p * 3)
                + 0.24 * Math.sin(p * 4) + 0.14 * Math.sin(p * 5))
               * st.scAmt * (0.26 + thr * 0.74) * 0.075;
      }

      /* turbo: dominant tone at twice shaft frequency, plus hiss */
      let turbo = 0;
      if (st.turboAmt > 0.02) {
        st.driftT += (gauss() * 0.004 - st.driftT) * 0.0004;
        const fSh = (22000 + 146000 * st.shaft) / 60 * (1 + st.driftT);
        st.tPh += fSh * inv; if (st.tPh > 1) st.tPh -= 1;
        const p = st.tPh * TAU;
        const am = 0.90 + 0.10 * Math.sin(st.samp * TAU * 19 * inv);
        const tone = (0.35 * Math.sin(p) + Math.sin(p * 2) + 0.45 * Math.sin(p * 3)
                    + 0.22 * Math.sin(p * 4)) * am;
        st.turbLp += (nz - st.turbLp) * 0.38;
        turbo = tone * st.shaft * st.turboAmt * 0.030
              + st.turbLp * st.massFlow * st.turboAmt * 0.075;
        if (thr < 0.2 && st.boost > 0.25) st.bov = Math.min(1, st.bov + 0.020);
        st.bov *= 0.9991;
        turbo += st.turbLp * st.bov * st.turboAmt * (st.umluft ? 0.15 : 0.10);
      }

      /* ---- gearbox: three mesh tones with runout sidebands ---- */
      let whine = 0;
      if (st.whineAmt > 0.02 && rpm > 700) {
        const es = rpm / 60;
        st.mShaft += es * inv; if (st.mShaft > 1) st.mShaft -= 1;
        st.mPh += es * st.meshZ * inv; if (st.mPh > 1) st.mPh -= 1;

        const lay = es / 1.55;
        const gz = st.gearZ[Math.min(st.gearZ.length - 1, st.gear - 1)] || 23;
        st.gShaft += lay * inv; if (st.gShaft > 1) st.gShaft -= 1;
        st.gPh += lay * gz * inv; if (st.gPh > 1) st.gPh -= 1;

        const prop = (st.spd / 2.05) * 3.7;
        st.fShaft += prop * inv; if (st.fShaft > 1) st.fShaft -= 1;
        st.fPh += prop * 11 * inv; if (st.fPh > 1) st.fPh -= 1;

        const rich = ph => Math.sin(ph * TAU) + 0.40 * Math.sin(ph * TAU * 2) + 0.18 * Math.sin(ph * TAU * 3);
        const sb = s => 1 + 0.19 * Math.sin(s * TAU);      /* shaft runout */

        const direct = st.gear === 5 ? 0.25 : 1;
        whine = (rich(st.mPh) * sb(st.mShaft)
               + rich(st.gPh) * sb(st.gShaft) * 0.55 * direct
               + rich(st.fPh) * sb(st.fShaft) * 0.45)
              * st.whineAmt * 0.021
              * (0.40 + 0.60 * thr + st.overrun * 1.6)     /* naked on the overrun */
              * Math.min(1, (rpm - 700) / 1500) * (shifting ? 0.2 : 1);
      }

      /* ---- what is under the tyres ---- */
      const sv = st.stopped ? 0 : Math.min(1, st.spd / 46);
      let road = 0;
      if (sv > 0.005) {
        if (st.surface === 1) {
          st.treadPh += st.spd * 30 * inv; if (st.treadPh > 1) st.treadPh -= 1;
          const tread = (st.treadPh < 0.5 ? 1 : -1) * 0.35 + nz * 0.65;
          st.roadLp += (tread - st.roadLp) * 0.42;
          road = st.roadLp * sv * 0.045
               + svfRun(st.scrub, nz, 0.055 + st.slip * 0.05, 0.35) * st.slip * sv * 0.16;
        } else if (st.surface === 2) {
          if (Math.random() < st.spd * 0.0125) st.stud = 1;
          st.stud *= 0.55;
          st.roadLp += (nz - st.roadLp) * 0.05;
          road = st.roadLp * sv * 0.085 + st.stud * nz * sv * 0.075;
        } else {
          st.roadLp += (nz - st.roadLp) * 0.20;
          st.roadLp2 += (st.roadLp - st.roadLp2) * 0.045;
          road = (st.roadLp - st.roadLp2) * sv * 0.13;
          if (Math.random() < sv * (0.0016 + st.slip * 0.030)) st.stone = 0.5 + Math.random() * 0.5;
          if (st.stone > 0.0001) {
            road += svfRun(st.stoneR, nz * st.stone, 0.052, 0.09) * sv * 0.55;
            st.stone *= 0.9955;
          }
        }
      }

      /* ---- wind through an uninsulated shell ---- */
      st.windLp += (nz - st.windLp) * 0.045;
      const wind = (st.windLp * 0.5 + svfRun(st.windR, st.windLp, 0.030, 0.9) * 0.6)
                 * sv * sv * sv * 0.30;

      /* ---- suspension and shell ---- */
      let body = 0;
      if (st.thump > 0.0005) {
        st.thumpPh += st.thumpF * inv; if (st.thumpPh > 1) st.thumpPh -= 1;
        body += Math.sin(st.thumpPh * TAU) * st.thump * 0.60; st.thump *= 0.99930;
      }
      if (st.ring > 0.0005) { body += svfRun(st.ringS, nz * st.ring, 0.13, 0.035) * 0.30; st.ring *= 0.9982; }
      if (st.clunk > 0.0005) { body += nz * st.clunk * 0.14; st.clunk *= 0.9970; }
      if (st.settle > 0.0005) { body += nz * st.settle * 0.05; st.settle *= 0.99975; }
      if (shifting) body += nz * 0.09 * st.mech;

      /* valvetrain, modulated at camshaft speed */
      const cam = 0.6 + 0.4 * Math.sin(st.mShaft * Math.PI);
      const mechNoise = nz * 0.022 * st.mech * cam * (0.3 + rev * 0.7);

      /* ---- rev limiter ---- */
      let cut = 1;
      if (rpm > st.redline * 0.985) {
        st.limPh += 84 * inv; if (st.limPh > 1) st.limPh -= 1;
        if (st.limPh < 0.42) { cut = 0.10; push(st.samp + 60, 0.5); }
      }

      /* ---- mix ---- */
      let s = ((exh * 0.55 + intake + scream + blower + mechNoise) * st.duck * st.bright * st.trim
             + turbo + whine + road + wind + body) * cut;

      /* soft knee only — hard clipping here would flatten the very
         transients the whole model exists to produce */
      s = s / (1 + Math.abs(s) * 0.32);
      st.out1 += (s - st.out1) * 0.88;
      out[i] = st.out1 * 0.95;
    }
  }

  return { render: render, setState: setState, setVoice: setVoice, bang: bang };
}
`;

  const WORKLET_SOURCE = DSP_SOURCE + `
class RallyEngineProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.eng = makeEngine(sampleRate);
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.voice) this.eng.setVoice(d.voice);
      if (d.state) this.eng.setState(d.state);
      if (d.bang)  this.eng.bang(d.bang, d.amt);
    };
  }
  process(inputs, outputs) {
    const ch = outputs[0][0];
    this.eng.render(ch, ch.length);
    const r = outputs[0][1];
    if (r) r.set(ch);
    return true;
  }
}
registerProcessor('rally-engine', RallyEngineProcessor);
`;

  /* ================================================================
     VOICES
     ================================================================ */
  const BASE = {
    cyl:4, odd:false, redline:7500, idle:1100,
    turboAmt:0.9, umluft:0, alagAmt:0.45, alagSize:1, scOrder:0, scAmt:0,
    restrict:0, intakeF:380, intakeQ:0.55, intakeAmt:0.6,
    whineAmt:0.6, meshZ:23, gearZ:[17,20,23,26,29,31],
    bright:1, mech:1, wg1Len:0.55, wg2Len:2.55, surge:0, shiftMs:0.06, seed:1, trim:1
  };

  const VOICES = {
    /* Rally1: narrow rev band, restrictor scream, and the anti-lag the
       FIA quietened when it banned the fresh-air valve — 4 to 8 a second,
       a hard burble rather than gunfire. Sequential box, 50 ms shifts. */
    yaris: { redline:7500, idle:1900, restrict:1.00, alagAmt:0.45, alagSize:0.70, turboAmt:0.86, seed:11,
             intakeF:430, intakeAmt:0.58, whineAmt:0.60, bright:1.04, wg2Len:2.4, shiftMs:0.055 },
    i20:   { redline:7500, idle:1950, restrict:1.06, alagAmt:0.48, alagSize:0.75, turboAmt:0.90, seed:12,
             intakeF:455, intakeAmt:0.60, whineAmt:0.64, bright:1.07, wg2Len:2.35, shiftMs:0.05 },
    puma:  { redline:7400, idle:1850, restrict:0.96, alagAmt:0.43, alagSize:0.68, turboAmt:0.84, seed:13,
             intakeF:410, intakeAmt:0.56, whineAmt:0.56, bright:1.01, wg2Len:2.5, shiftMs:0.06 },
    fabia: { redline:7000, idle:1600, restrict:0.66, alagAmt:0.28, alagSize:0.55, turboAmt:0.68, seed:14,
             intakeF:390, intakeAmt:0.48, whineAmt:0.44, bright:0.95, wg2Len:2.6, shiftMs:0.07 },
    c3r2:  { redline:7000, idle:1600, restrict:0.64, alagAmt:0.27, alagSize:0.55, turboAmt:0.68, seed:15,
             intakeF:385, intakeAmt:0.47, whineAmt:0.42, bright:0.94, wg2Len:2.6, shiftMs:0.07 },

    /* Inline five on 144 degrees: orders 2.5, 5, 7.5 — the half-integer
       family nothing else here has. Umluft recirculation holds the turbo
       up on a shut throttle, so it hisses and pops fat and lazy, two or
       three a second, rather than machine-gunning. H-pattern dog box. */
    s1e2:  { cyl:5, redline:8000, idle:1250, turboAmt:1.00, umluft:1,
             alagAmt:0.20, alagSize:1.90, seed:21,
             intakeF:300, intakeAmt:0.55, whineAmt:0.85, meshZ:25, surge:1,
             bright:0.88, mech:1.15, wg1Len:0.62, wg2Len:2.9, shiftMs:0.28 },

    /* Twincharged: the Volumex is the anti-lag, so it barely needs any */
    s4:    { cyl:4, redline:8200, idle:1300, turboAmt:0.95, alagAmt:0.11, alagSize:1.00, seed:22,
             scOrder:4.8, scAmt:0.85, intakeF:420, intakeAmt:0.62, surge:1,
             whineAmt:0.78, bright:1.12, mech:1.15, wg1Len:0.50, wg2Len:2.2, shiftMs:0.26 },

    /* Mid-engined: it all arrives unfiltered, and the intake trumpets are
       right behind the driver's head */
    t16:   { cyl:4, redline:8000, idle:1250, turboAmt:0.95, alagAmt:0.30, alagSize:1.30, seed:23,
             intakeF:440, intakeAmt:1.00, intakeQ:0.30, surge:1,
             whineAmt:0.74, bright:1.18, mech:1.15, wg1Len:0.48, wg2Len:2.0, shiftMs:0.26 },
    /* Cosworth BDT: hard, metallic, mechanically noisy */
    rs200: { cyl:4, redline:8000, idle:1250, turboAmt:0.92, alagAmt:0.30, alagSize:1.30, seed:24,
             intakeF:470, intakeAmt:0.95, intakeQ:0.30, surge:1,
             whineAmt:0.72, bright:1.28, mech:1.40, wg1Len:0.46, wg2Len:2.05, shiftMs:0.26 },

    /* 90 degree V6, 9000 rpm, no turbo at all. Order 3 puts the
       fundamental nearly an octave above the fours — it buzzes where they
       hammer — six throttle bodies make the intake co-equal with the
       exhaust, and the overrun is dry, bright, rich-mixture crackle. */
    m6r4:  { cyl:6, redline:9000, idle:1550, turboAmt:0, alagAmt:0.34, alagSize:0.45, seed:25,
             intakeF:520, intakeAmt:1.65, intakeQ:0.26,
             whineAmt:0.92, meshZ:27, bright:1.22, mech:1.45,
             wg1Len:0.44, wg2Len:1.9, shiftMs:0.26 },

    /* Roots supercharged, rear drive: rigid, immediate, no lag anywhere
       in the chain, and essentially nothing on the overrun */
    o37:   { cyl:4, redline:8400, idle:1200, turboAmt:0, alagAmt:0.06, alagSize:0.65, seed:26,
             scOrder:4.8, scAmt:1.00, intakeF:400, intakeAmt:0.72,
             whineAmt:0.56, meshZ:21, bright:1.10, mech:1.25,
             wg1Len:0.52, wg2Len:2.45, shiftMs:0.30 },

    bx4tc: { cyl:4, redline:7200, idle:1100, turboAmt:0.85, alagAmt:0.22, alagSize:1.00, seed:27,
             intakeF:360, intakeAmt:0.55, whineAmt:0.55, bright:0.94, mech:1.10,
             wg1Len:0.58, wg2Len:2.8, shiftMs:0.28 },
    r5max: { cyl:4, redline:7600, idle:1200, turboAmt:0.94, alagAmt:0.28, alagSize:1.20, seed:28,
             intakeF:430, intakeAmt:0.82, intakeQ:0.34, surge:1,
             whineAmt:0.60, bright:1.14, mech:1.20, wg1Len:0.50, wg2Len:2.1, shiftMs:0.27 },
    manta: { cyl:4, redline:8000, idle:1100, turboAmt:0, alagAmt:0.08, alagSize:0.55, seed:29,
             intakeF:390, intakeAmt:0.88, intakeQ:0.32,
             whineAmt:0.62, bright:1.06, mech:1.25, wg1Len:0.55, wg2Len:2.7, shiftMs:0.30 },
    p959:  { cyl:6, redline:7800, idle:1150, turboAmt:0.90, alagAmt:0.20, alagSize:1.00, seed:30,
             intakeF:340, intakeAmt:0.55, whineAmt:0.50, meshZ:24, surge:1,
             bright:0.98, mech:1.00, wg1Len:0.58, wg2Len:2.6, shiftMs:0.22 }
  };

  const CAR_VOICE = {
    'Toyota GR Yaris Rally1':'yaris', 'Hyundai i20 N Rally1':'i20', 'Ford Puma Rally1':'puma',
    'Škoda Fabia RS Rally2':'fabia', 'Citroën C3 Rally2':'c3r2',
    'Audi Sport quattro S1 E2':'s1e2', 'Lancia Delta S4':'s4',
    'Peugeot 205 Turbo 16 E2':'t16', 'Ford RS200':'rs200', 'MG Metro 6R4':'m6r4',
    'Citroën BX 4TC':'bx4tc', 'Renault 5 Maxi Turbo':'r5max', 'Opel Manta 400':'manta',
    'Lancia Rally 037':'o37', 'Porsche 959 Rally':'p959'
  };

  /* ================================================================
     HOST GRAPH
     ================================================================ */
  let ctx = null, master = null, comp = null, limiter = null, cabin = null, on = false;
  let node = null, fallback = null, ready = false;
  let voice = Object.assign({}, BASE), voiceKey = 'yaris';
  let gearTops = [0, 48, 76, 106, 138, 172, 205];
  let prevGear = 1, speech = true, lastSaid = 0;

  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    /* Two-stage dynamics: an impulse-driven model has a 12-18 dB crest
       factor, so the compressor must be fast enough not to swallow the
       transients and a limiter catches the bangs. */
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 6; comp.ratio.value = 3;
    comp.attack.value = 0.003; comp.release.value = 0.12;

    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.5; limiter.knee.value = 0; limiter.ratio.value = 20;
    limiter.attack.value = 0.0005; limiter.release.value = 0.05;

    /* Cabin transfer function — the axial modes of a 2.4 x 1.5 x 1.2 m
       steel box. Fixed frequencies: they never track engine speed. */
    const mk = (type, f, q, g) => {
      const b = ctx.createBiquadFilter();
      b.type = type; b.frequency.value = f;
      if (q) b.Q.value = q;
      if (g !== undefined) b.gain.value = g;
      return b;
    };
    const c1 = mk('lowshelf', 110, 0, 5);
    const c2 = mk('peaking', 71, 6, 4);
    const c3 = mk('peaking', 114, 5, 3);
    const c4 = mk('peaking', 143, 7, 3.5);
    const c5 = mk('peaking', 330, 1.2, -3);
    const c6 = mk('highshelf', 4500, 0, -6);
    c1.connect(c2); c2.connect(c3); c3.connect(c4); c4.connect(c5); c5.connect(c6);
    cabin = { input: c1, output: c6 };

    master = ctx.createGain();
    master.gain.value = 0;
    cabin.output.connect(master);
    master.connect(comp); comp.connect(limiter); limiter.connect(ctx.destination);
    return true;
  }

  async function build() {
    if (ready) return;
    ready = true;
    try {
      const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      node = new AudioWorkletNode(ctx, 'rally-engine', { outputChannelCount: [2] });
      node.connect(cabin.input);
      post({ voice: voice });
    } catch (e) {
      try {
        const eng = new Function(DSP_SOURCE + '; return makeEngine;')()(ctx.sampleRate);
        const sp = ctx.createScriptProcessor(1024, 0, 1);
        sp.onaudioprocess = ev => eng.render(ev.outputBuffer.getChannelData(0), ev.outputBuffer.length);
        sp.connect(cabin.input);
        fallback = { sp, eng };
        eng.setVoice(voice);
      } catch (e2) { ready = false; }
    }
  }

  function post(m) {
    if (node) node.port.postMessage(m);
    else if (fallback) {
      if (m.voice) fallback.eng.setVoice(m.voice);
      if (m.state) fallback.eng.setState(m.state);
      if (m.bang) fallback.eng.bang(m.bang, m.amt);
    }
  }

  function enable(v) {
    on = v;
    if (v) {
      if (!init()) return false;
      if (ctx.state === 'suspended') ctx.resume();
      build();
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.linearRampToValueAtTime(0.30, ctx.currentTime + 0.35);
    } else {
      if (ctx && master) {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.2);
      }
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    }
    return true;
  }

  function setCar(car) {
    if (!car) return;
    voiceKey = CAR_VOICE[car.name] || 'yaris';
    voice = Object.assign({}, BASE, VOICES[voiceKey]);
    const top = car.cls === 'Group B' ? 200 : 196;
    gearTops = [0, top * 0.245, top * 0.385, top * 0.53, top * 0.69, top * 0.855, top];
    prevGear = 1;
    post({ voice: voice });
  }

  function update(speed, target, surface, stopped, slip, rate, throttle) {
    let gear = 1;
    for (let i = 1; i < gearTops.length; i++) if (speed > gearTops[i] * 0.94) gear = i + 1;
    gear = Math.min(gear, 6);

    const lo = gearTops[gear - 1], hi = gearTops[gear];
    const frac = Math.max(0, Math.min(1, (speed - lo) / Math.max(1, hi - lo)));

    const idle = voice.idle, red = voice.redline;
    let rpm = idle + (red - idle) * (0.32 + frac * 0.68);
    if (stopped || speed < 1.5) rpm = idle * (1 + Math.random() * 0.04);

    /* The simulation tells us what the right foot is doing. Deriving it here
       from (target - speed) looked reasonable but was nearly constant, since
       the car tracks its target closely — which held the engine at one load
       for a whole stage and meant the overrun never happened. */
    let thr;
    if (throttle !== undefined) thr = Math.max(0, Math.min(1, throttle));
    else {
      thr = stopped ? 0.05 : Math.max(0, Math.min(1, (target - speed) / 14 + 0.62));
      if (!stopped && speed > target + 4) thr = 0.02;
    }
    if (stopped) thr = 0.04;

    if (on && ready) {
      if (gear > prevGear) post({ bang: 'shift', amt: 1 });
      prevGear = gear;
      post({ state: {
        rpm: rpm, thr: thr, spd: speed / 3.6, gear: gear, slip: slip || 0,
        surface: surface === 'tarmac' ? 1 : surface === 'snow' ? 2 : 0,
        stopped: stopped ? 1 : 0, rate: rate || 1
      } });
    }
    return { gear: gear, rpm: (rpm - idle) / (red - idle), load: thr };
  }

  function event(kind, amt) { if (on && ready) post({ bang: kind, amt: amt === undefined ? 1 : amt }); }

  /* The co-driver. Onboards take the intercom feed, so the delivery is
     flat, fast and clipped rather than conversational. */
  function say(text) {
    if (!on || !speech || !window.speechSynthesis || !text) return;
    const sy = window.speechSynthesis;
    if (sy.speaking && sy.pending) return;
    const now = performance.now();
    if (now - lastSaid < 240) return;
    lastSaid = now;
    const u = new SpeechSynthesisUtterance(
      String(text).replace(/…/g, '').replace(/do not cut/i, "don't cut"));
    u.rate = 1.6; u.pitch = 0.9; u.volume = 0.9;
    const vs = sy.getVoices();
    const pick = vs.find(v => /en[-_]GB/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang));
    if (pick) u.voice = pick;
    try { sy.speak(u); } catch (e) {}
  }
  function speechOn(v) { speech = v; if (!v && window.speechSynthesis) window.speechSynthesis.cancel(); }

  function blip(freq, dur, type, vol) {
    if (!on || !ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    g.gain.value = 0;
    o.connect(g); g.connect(comp);
    const t = ctx.currentTime;
    g.gain.linearRampToValueAtTime(vol || 0.14, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 0.12));
    o.start(t); o.stop(t + (dur || 0.12) + 0.02);
  }

  const sfx = {
    split:  () => { blip(1046, 0.07, 'square', 0.10); setTimeout(() => blip(1568, 0.11, 'square', 0.09), 80); },
    radio:  () => { blip(1800, 0.02, 'square', 0.030); setTimeout(() => blip(1100, 0.04, 'sine', 0.035), 32); },
    alert:  () => { blip(340, 0.13, 'sawtooth', 0.09); setTimeout(() => blip(250, 0.19, 'sawtooth', 0.08), 115); },
    go:     () => blip(560, 0.45, 'square', 0.12),
    beep:   () => blip(740, 0.11, 'square', 0.09),
    click:  () => blip(1500, 0.02, 'square', 0.030),
    impact: () => event('hit', 1),
    land:   () => event('land', 1),
    gravel: () => event('bump', 1)
  };

  return { enable, update, setCar, event, say, speechOn, sfx,
           isOn: () => on, voiceKey: () => voiceKey };
})();
