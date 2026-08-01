/* ============================================================
   sim.js : the stage simulation engine
   All crews run the stage in parallel (real rallies use interval
   starts; the tracker aligns every run from its own start line so
   the gaps you see are live "virtual splits").
   ============================================================ */

const SIM = (() => {

  const MARKER = 100;           // virtual split resolution, metres
  const DT     = 0.10;          // fixed simulation step, seconds

  const COMPONENTS = [
    { id:'engine',  name:'Engine',       fix:12 },
    { id:'gearbox', name:'Transmission', fix:10 },
    { id:'susp',    name:'Suspension',   fix:8  },
    { id:'steer',   name:'Steering',     fix:9  },
    { id:'cool',    name:'Cooling',      fix:7  },
    { id:'body',    name:'Bodywork',     fix:5  }
  ];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------------------------------------------------------------- */
  class Runner {
    constructor(entry, stage, opts) {
      this.entry   = entry;                 // persistent rally entry
      this.crew    = entry.crew;
      this.machine = entry.machine;
      this.isPlayer = entry.isPlayer;
      this.stage   = stage;

      this.dist = 0; this.speed = 0; this.time = 0; this.throttle = 0.5;
      this.finished = false; this.retired = false; this.retireReason = '';
      this.segIdx = -1; this.marker = 0;
      this.samples = new Float64Array(Math.floor(stage.length / MARKER) + 2).fill(-1);
      this.splitTimes = [];
      this.stopFor = 0; this.stopReason = '';
      this.pace = entry.isPlayer ? 2 : this.aiPace(0);
      this.cutting = false;

      this.tyre = entry.tyre;
      this.wear = 0;
      this.punctured = false; this.punctureDist = 0;
      this.temp = opts.ambient + 62;
      this.confidence = clamp(0.86 + (entry.crew.consistency - 88) * 0.008 + entry.confidence * 0.14, 0.55, 1.12);
      this.stamina = entry.stamina;
      this.dmg = Object.assign({}, entry.dmg);
      this.setup = entry.setup;
      this.roadPos = entry.roadPos;         // 1 = first on the road
      this.moments = [];
      this.topSpeed = 0;
      this.trace = [];                      // {d, v} for the post-stage chart
      this.jitterSeed = STAGE.rngFrom(STAGE.hash(entry.crew.id + stage.name));
      this.segJit = 0;
      this.penalty = 0;                     // road-section / service penalties
      this.notesIdx = 0;
    }

    /* setup suitability, returns a small multiplier around 1.0 */
    setupScore() {
      const d = this.stage.def, s = this.setup;
      let m = 1;
      if (s.susp === 'soft')  m += (d.rough - 0.5) * 0.026 - (0.5 - d.rough) * 0.004;
      if (s.susp === 'stiff') m += (0.5 - d.rough) * 0.026 + (d.speed - 0.5) * 0.006;
      if (s.diff === 'lock')  m += (this.stage.surf === 'tarmac' ? -0.014 : 0.012) + (d.twist - 0.5) * 0.010;
      if (s.diff === 'open')  m += (this.stage.surf === 'tarmac' ? 0.010 : -0.006);
      if (s.gear === 'short') m += (d.twist - 0.5) * 0.020 - (d.speed - 0.5) * 0.014;
      if (s.gear === 'long')  m += (d.speed - 0.5) * 0.020 - (d.twist - 0.5) * 0.014;
      if (s.notes === 'agg')  m += 0.012;
      if (s.notes === 'safe') m -= 0.006;
      return m;
    }

    setupRisk() {
      const d = this.stage.def, s = this.setup;
      let r = 1;
      if (s.susp === 'stiff') r += d.rough * 0.30;
      if (s.susp === 'soft')  r -= d.rough * 0.16;
      if (s.notes === 'agg')  r += 0.34;
      if (s.notes === 'safe') r -= 0.20;
      if (s.diff === 'lock' && this.stage.surf === 'tarmac') r += 0.10;
      return r;
    }

    aiPace() {
      // everyone in a works car is trying; the difference is how much margin they leave
      const a = this.crew.aggression;
      return a > 0.86 ? 4 : a > 0.62 ? 3 : 2;
    }
  }

  /* ---------------------------------------------------------------- */
  class Simulation {
    constructor(event, stage) {
      this.event = event;
      this.stage = stage;
      this.weather = event.weather;
      this.ambient = this.weather.tempC;
      this.runners = event.entries
        .filter(e => !e.out)
        .map(e => new Runner(e, stage, { ambient: this.ambient }));
      this.player = this.runners.find(r => r.isPlayer);
      this.bestAt = new Float64Array(Math.floor(stage.length / MARKER) + 2).fill(-1);
      this.t = 0;
      this.done = false;
      this.feed = [];      // stage wire, newest last
      this.radio = [];     // co-driver / engineer lines for the player
      this.notes = [];     // pace notes already called for the player
      this.weatherEvents = this.planWeather();
      this.grip = this.weather.grip;
      this.visibility = this.weather.vis;
      this.rain = this.weather.rain;
      this.rnd = STAGE.rngFrom(stage.seed ^ 0x9e3779b9);
    }

    planWeather() {
      const evs = [];
      const w = this.weather;
      const r = STAGE.rngFrom(this.stage.seed ^ 0x1234);
      if (w.changing) {
        const n = 1 + (r() < 0.4 ? 1 : 0);
        for (let i = 0; i < n; i++) {
          const at = this.stage.length * (0.18 + r() * 0.62);
          const worse = w.trend === 'worse' ? true : w.trend === 'better' ? false : r() < 0.5;
          evs.push({ at, worse, done: false });
        }
        evs.sort((a, b) => a.at - b.at);
      }
      return evs;
    }

    log(txt, kind) { this.feed.push({ t: this.t, txt, kind: kind || 'info' }); }
    say(who, txt, kind) { this.radio.push({ t: this.t, who, txt, kind: kind || '' }); }

    /* ---------- per-runner physics ---------- */
    targetSpeed(r, seg) {
      const st = this.stage, d = st.def;
      let v = seg.base;                                   // km/h reference

      // surface & tyre
      const ty = DATA.TYRES[r.tyre];
      let surfMul = 1;
      if (st.surf === 'tarmac') surfMul = 1.06;
      else if (st.surf === 'snow') surfMul = 0.95;
      v *= surfMul;

      // a battered, narrow road is simply slower than a smooth open one
      v *= 1 - d.rough * 0.10 - d.narrow * 0.04;

      let tyreMul = ty.grip;
      if (ty.surf !== st.surf && !(ty.surf === 'gravel' && st.surf === 'snow')) tyreMul -= 0.085;
      if (st.surf === 'snow' && ty.id !== 'snow') tyreMul -= 0.16;
      tyreMul *= (1 - Math.pow(r.wear, 2.2) * 0.115);
      if (this.rain > 0.25) tyreMul *= (1 - (1 - ty.wet) * this.rain * 1.4);
      if (r.punctured) tyreMul *= 0.80;
      v *= tyreMul;

      // conditions
      v *= this.grip;
      v *= (0.965 + this.visibility * 0.035);

      // machine
      const m = r.machine;
      const surfBias = st.surf === 'tarmac' ? m.tarmac : st.surf === 'snow' ? m.snow : m.gravel;
      v *= 1 + (surfBias - 1) * 0.45;
      v *= 1 + (m.power - 92) * 0.0013 * (0.4 + d.speed * 0.9);
      v *= 1 + (m.handling - 92) * 0.0013 * (0.4 + d.twist * 0.9);

      // crew
      v *= 1 + (r.crew.pace - 92) * 0.00165;
      v *= 1 + (r.crew.adaptability - 88) * 0.0009 * (this.rain + (1 - this.visibility) * 1.2);
      v *= 0.955 + r.confidence * 0.045;
      v *= 0.985 + r.stamina * 0.015;

      // driver input
      v *= DATA.PACE[r.pace].spd;
      if (r.cutting) v *= 1.014;

      // setup
      v *= r.setupScore();

      // damage
      const dm = r.dmg;
      v *= 1 - (1 - dm.susp / 100) * (0.08 + d.rough * 0.16);
      v *= 1 - (1 - dm.steer / 100) * (0.05 + d.twist * 0.13);
      v *= 1 - (1 - dm.engine / 100) * 0.13;
      v *= 1 - (1 - dm.body / 100) * 0.035;
      if (r.temp > 112) v *= 1 - clamp((r.temp - 112) / 60, 0, 0.16);

      // road position — on loose surfaces the first cars sweep the gravel away
      if (st.surf === 'gravel' && !this.event.secondPass) {
        v *= 1 - (Math.max(0, 6 - r.roadPos) * 0.0028);
      } else if (st.surf === 'gravel' && this.event.secondPass) {
        v *= 1 + (Math.max(0, 6 - r.roadPos) * 0.0012);
      }

      // how well this particular corner was judged — decided once, on entry
      v *= 1 + r.segJit;

      return v / 3.6;   // m/s
    }

    incidentCheck(r, seg) {
      const st = this.stage, d = st.def;
      const pace = DATA.PACE[r.pace];
      let p = 0.0040;

      // fast *corners* bite hardest — a straight is the safest place on
      // the stage, however quickly you are going down it
      if (seg.kind === 'corner') {
        const commitment = Math.abs(seg.angle || 0) * (seg.base / 90);
        p *= 0.55 + Math.pow(seg.base / 110, 1.35) * (0.5 + commitment * 0.9);
      } else {
        p *= 0.18;
      }
      p *= seg.riskMul || 1;
      p *= pace.risk;
      p *= r.setupRisk();
      p *= 1 + Math.pow(r.wear, 3) * 1.5;
      p *= 1 + (1 - this.grip) * 3.4;
      p *= 1 + (1 - this.visibility) * 1.1;
      p *= 1 + d.rough * 0.55 + d.narrow * 0.35;
      p *= 1 - (r.crew.consistency - 86) * 0.020;
      p *= 1 - (r.stamina - 0.8) * 0.35;
      p *= 2 - r.confidence;
      // cutting is close to free on a clean inside, and a very bad idea
      // exactly where the co-driver told you not to
      if (r.cutting) {
        p *= (seg.haz === 'cut' || seg.haz === 'rocks') ? 4.2
           : (seg.haz === 'narrows' || seg.haz === 'ruts' || seg.haz === 'off_camb') ? 1.9
           : 1.12;
      }
      p *= r.punctured ? 1.7 : 1;
      p *= 1 + (1 - r.dmg.steer / 100) * 1.2 + (1 - r.dmg.susp / 100) * 0.9;
      p *= r.machine.risk || 1;                         // Group B bites
      if (r.isPlayer) p *= 0.90;                        // slight favour to the player

      // soft saturation rather than a hard cap: taking more risk is always
      // worth at least a little more risk, so cutting and attacking never
      // become free once some invisible ceiling has been hit
      const pmax = 0.075;
      p = pmax * (1 - Math.exp(-p / pmax));

      if (this.rnd() > p) return null;

      /* pick an outcome — most "incidents" are nothing more than a wobble.
         The tail is continuous in pace: every instruction can end a rally,
         ATTACK is just far likelier to. */
      const roll = this.rnd();
      const sev = pace.risk / 1.6;
      const mech = 1 - (r.crew.mechanical - 86) * 0.02;
      const crashOdds = 0.0016 + 0.010 * Math.pow(sev, 2.2);

      if (roll < 0.56) return { type: 'moment', loss: 0.3 + this.rnd() * 1.1 };
      if (roll < 0.78) return { type: 'wide',   loss: 1.2 + this.rnd() * 3.0 };
      if (roll < 0.870) return { type: 'spin',  loss: 4 + this.rnd() * 9 };
      if (roll < 0.930) return { type: 'punc',  loss: 0 };
      if (roll < 0.972) return { type: 'dmg',   loss: 1 + this.rnd() * 4, mech };
      if (roll < 1 - crashOdds) return { type: 'off', loss: 14 + this.rnd() * 70 * sev };
      return { type: 'crash' };
    }

    applyIncident(r, inc, seg) {
      const name = r.crew.driver;
      const where = (r.dist / 1000).toFixed(1) + ' km';
      switch (inc.type) {
        case 'moment':
          r.stopFor = 0; r.speed *= 0.72; r.time += inc.loss * 0.35;
          r.confidence = clamp(r.confidence - 0.03, 0.5, 1.2);
          if (r.isPlayer) this.say('CO-DRIVER', 'Whoa — careful, careful.', 'warn');
          r.moments.push({ d: r.dist, txt: 'Moment', loss: inc.loss * 0.35 });
          break;
        case 'wide':
          r.stopFor = 0.4; r.speed *= 0.35; r.time += inc.loss * 0.6;
          r.confidence = clamp(r.confidence - 0.07, 0.5, 1.2);
          r.dmg.body = clamp(r.dmg.body - 3 - this.rnd() * 6, 0, 100);
          if (r.isPlayer) this.say('CO-DRIVER', 'Ran wide there, we lost a couple of seconds.', 'warn');
          else if (this.rnd() < 0.35) this.log(name + ' runs wide at ' + where, 'warn');
          r.moments.push({ d: r.dist, txt: 'Ran wide', loss: inc.loss * 0.6 });
          break;
        case 'spin':
          r.stopFor = inc.loss * 0.55; r.stopReason = 'Spin — reversing back';
          r.speed = 0;
          r.confidence = clamp(r.confidence - 0.14, 0.5, 1.2);
          r.dmg.body = clamp(r.dmg.body - 4 - this.rnd() * 8, 0, 100);
          if (r.isPlayer) this.say('CO-DRIVER', 'Spun it! Reverse, reverse — go go go.', 'bad');
          else this.log(name + ' spins at ' + where + ', losing time', 'warn');
          r.moments.push({ d: r.dist, txt: 'Spin', loss: inc.loss * 0.55 });
          break;
        case 'punc':
          if (r.punctured) { r.dmg.susp = clamp(r.dmg.susp - 14, 0, 100); break; }
          r.punctured = true; r.punctureDist = r.dist;
          r.confidence = clamp(r.confidence - 0.05, 0.5, 1.2);
          if (r.isPlayer) this.say('ENGINEER', 'Puncture — rear left is down. Your call: stop and change, or run it in.', 'bad');
          else this.log(name + ' picks up a puncture at ' + where, 'warn');
          r.moments.push({ d: r.dist, txt: 'Puncture', loss: 0 });
          break;
        case 'dmg': {
          const comp = COMPONENTS[Math.floor(this.rnd() * COMPONENTS.length)];
          const amount = (8 + this.rnd() * 26) * inc.mech * (1.85 - r.machine.durability / 100);
          r.dmg[comp.id] = clamp(r.dmg[comp.id] - amount, 0, 100);
          r.stopFor = 0; r.time += inc.loss * 0.4;
          r.confidence = clamp(r.confidence - 0.06, 0.5, 1.2);
          if (r.isPlayer) this.say('ENGINEER', 'Big hit — we are seeing ' + comp.name.toLowerCase() + ' damage. Watch the temperatures.', 'bad');
          else if (this.rnd() < 0.4) this.log(name + ' takes a hit — ' + comp.name.toLowerCase() + ' damage', 'warn');
          r.moments.push({ d: r.dist, txt: comp.name + ' damage', loss: inc.loss * 0.4 });
          if (r.dmg[comp.id] <= 0) this.retire(r, comp.name + ' failure');
          break;
        }
        case 'off':
          r.stopFor = inc.loss; r.stopReason = 'Off the road';
          r.speed = 0;
          r.confidence = clamp(r.confidence - 0.22, 0.5, 1.2);
          r.dmg.body = clamp(r.dmg.body - 12 - this.rnd() * 20, 0, 100);
          r.dmg.susp = clamp(r.dmg.susp - 6 - this.rnd() * 18, 0, 100);
          if (r.isPlayer) this.say('CO-DRIVER', 'We are off! Off the road at ' + where + '. Are you okay? Try reverse.', 'bad');
          else this.log(name + ' is OFF at ' + where + ' — losing big time', 'bad');
          r.moments.push({ d: r.dist, txt: 'Off the road', loss: inc.loss });
          break;
        case 'crash':
          if (this.rnd() < 0.55) {
            this.retire(r, 'Heavy accident');
          } else {
            r.stopFor = 90 + this.rnd() * 210; r.stopReason = 'Beached — digging out';
            r.speed = 0;
            r.dmg.susp = clamp(r.dmg.susp - 30, 0, 100);
            r.dmg.body = clamp(r.dmg.body - 40, 0, 100);
            r.confidence = clamp(r.confidence - 0.35, 0.5, 1.2);
            if (r.isPlayer) this.say('CO-DRIVER', 'We are beached. Out of the car — get the shovel.', 'bad');
            else this.log(name + ' is beached and stuck at ' + where, 'bad');
            r.moments.push({ d: r.dist, txt: 'Beached', loss: r.stopFor });
          }
          break;
      }
    }

    retire(r, reason) {
      if (r.retired) return;
      r.retired = true; r.retireReason = reason; r.speed = 0;
      this.log(r.crew.driver + ' RETIRES — ' + reason.toLowerCase(), 'bad');
      if (r.isPlayer) this.say('ENGINEER', 'That is the end of our stage. ' + reason + '. We will look at a restart tomorrow.', 'bad');
    }

    /* ---------- one fixed step ---------- */
    step() {
      if (this.done) return;
      this.t += DT;

      // weather changes
      for (const ev of this.weatherEvents) {
        if (ev.done) continue;
        const lead = this.runners.reduce((m, r) => Math.max(m, r.dist), 0);
        if (lead >= ev.at) {
          ev.done = true;
          if (ev.worse) {
            this.grip = clamp(this.grip - 0.035 - Math.random() * 0.03, 0.74, 1.06);
            this.rain = clamp(this.rain + 0.35, 0, 1);
            this.visibility = clamp(this.visibility - 0.18, 0.35, 1);
            this.log('Rain is sweeping across the stage — conditions deteriorating', 'weather');
            if (this.player && !this.player.finished) this.say('ENGINEER', 'Rain has arrived on the second half. Grip is going away.', 'warn');
          } else {
            this.grip = clamp(this.grip + 0.030, 0.74, 1.06);
            this.rain = clamp(this.rain - 0.30, 0, 1);
            this.visibility = clamp(this.visibility + 0.14, 0.35, 1);
            this.log('The road is drying — grip improving through the stage', 'weather');
            if (this.player && !this.player.finished) this.say('ENGINEER', 'It is drying out ahead. You can lean on it more.', 'good');
          }
        }
      }

      let alive = 0;
      for (const r of this.runners) {
        if (r.finished || r.retired) continue;
        alive++;
        r.time += DT;

        if (r.stopFor > 0) {
          r.stopFor -= DT;
          r.speed = 0;
          if (r.stopFor <= 0) {
            r.stopFor = 0; r.stopReason = '';
            if (r.isPlayer) this.say('CO-DRIVER', 'Okay, we are moving again. Go.', '');
          }
          continue;
        }

        const si = STAGE.segAt(this.stage, r.dist);
        const seg = this.stage.segs[si];

        if (si !== r.segIdx) {
          r.segIdx = si;
          r.segJit = (r.jitterSeed() - 0.5) * (0.070 - (r.crew.consistency - 80) * 0.0022);
          const inc = this.incidentCheck(r, seg);
          if (inc) this.applyIncident(r, inc, seg);
          if (r.retired) continue;
          // slow confidence rebuild through clean corners
          r.confidence = clamp(r.confidence + 0.0035, 0.5, 1.15);
        }

        // longitudinal model, with the co-driver's notes read far enough ahead
        // that the car brakes *before* the corner rather than in it
        let tgt = this.targetSpeed(r, seg);
        const accel = 8.6 * (0.85 + r.machine.power / 260) * (r.dmg.gearbox / 100 * 0.4 + 0.6);
        const brake = 12.5 * (0.9 + this.grip * 0.14);
        const nxt = this.stage.segs[si + 1];
        if (nxt) {
          const tn = this.targetSpeed(r, nxt);
          if (tn < r.speed) {
            const need = (r.speed * r.speed - tn * tn) / (2 * brake);
            if (need >= seg.end - r.dist) tgt = tn;
          }
        }
        const vBefore = r.speed;
        if (r.speed < tgt) r.speed = Math.min(tgt, r.speed + accel * DT);
        else r.speed = Math.max(tgt, r.speed - brake * DT);

        // What the driver's right foot is actually doing, derived from the
        // car's longitudinal acceleration. This drives the engine audio, so
        // it has to be the real thing: hard on the throttle out of a corner,
        // completely off it under braking, feathered in between.
        const dv = (r.speed - vBefore) / DT;
        // Holding a speed is not one throttle position: pinning 180 km/h down
        // a straight is nearly flat out, holding a hairpin is a third of that.
        const steady = 0.26 + 0.64 * Math.min(1, tgt / 48);
        r.throttle = clamp(
          dv > 0.4  ? Math.min(1, steady + 0.30) :
          dv < -0.8 ? Math.max(0, 0.06 + dv * 0.035)
                    : steady + dv * 0.22, 0, 1);

        const adv = r.speed * DT;
        r.dist += adv;
        r.topSpeed = Math.max(r.topSpeed, r.speed);

        // tyres
        const abras = 0.55 + this.stage.def.rough * 0.75 + (this.stage.surf === 'tarmac' ? 0.35 : 0);
        const wearK = 1.9e-5 * DATA.TYRES[r.tyre].wear * DATA.PACE[r.pace].wear * abras
                    * (1 - (r.crew.tyreCare - 86) * 0.006)
                    * (r.setup.diff === 'lock' ? 1.12 : r.setup.diff === 'open' ? 0.93 : 1)
                    * (r.cutting ? 1.15 : 1);
        r.wear = clamp(r.wear + adv * wearK, 0, 1.25);

        // running on a flat destroys the corner and then the suspension
        if (r.punctured && r.dist - r.punctureDist > 2600) {
          r.dmg.susp = clamp(r.dmg.susp - 0.012 * (this.stage.def.rough + 0.4), 0, 100);
          if (r.dmg.susp <= 0) this.retire(r, 'Suspension failure on a flat tyre');
        }

        // water temperature — an equilibrium the engine chases, set by how hard
        // it is working, how much air is going through the radiator, and whether
        // the radiator is still where the factory put it
        // Airflow has to beat the heat the engine is making, otherwise a
        // slow twisty stage would be the *coolest* case, which is backwards.
        const work = DATA.PACE[r.pace].heat * (0.5 + this.stage.def.twist * 0.5);
        const airflow = clamp(r.speed / 34, 0, 1.35);
        const target = this.ambient + 58
                     + work * 34
                     - airflow * 30
                     + (1 - r.dmg.cool / 100) * 34
                     + (1 - r.dmg.engine / 100) * 8;
        r.temp += (target - r.temp) * 0.32 * DT;
        r.temp = clamp(r.temp, this.ambient + 20, 168);
        if (r.temp > 118) {
          r.dmg.engine = clamp(r.dmg.engine - 0.05 * DT * (r.temp - 118), 0, 100);
          if (r.isPlayer && !r._hotWarn) { r._hotWarn = true; this.say('ENGINEER', 'Water temp is past the limit — back off or we cook the engine.', 'bad'); }
          if (r.dmg.engine <= 0) this.retire(r, 'Engine failure — overheated');
        } else if (r.temp < 112) { r._hotWarn = false; }

        // stamina
        const drain = (0.55 + DATA.PACE[r.pace].risk * 0.35 + this.stage.def.rough * 0.5 + (1 - this.visibility) * 0.6) * 1.1e-4;
        r.stamina = clamp(r.stamina - drain * DT, 0.45, 1);

        // markers / virtual splits
        while (r.marker * MARKER <= r.dist && r.marker < r.samples.length) {
          r.samples[r.marker] = r.time;
          const b = this.bestAt[r.marker];
          if (b < 0 || r.time < b) this.bestAt[r.marker] = r.time;
          r.marker++;
        }

        // official splits
        for (let i = r.splitTimes.length; i < this.stage.splits.length; i++) {
          if (r.dist >= this.stage.splits[i]) {
            r.splitTimes.push(r.time);
            if (r.isPlayer) {
              const g = this.gapAtSplit(r, i);
              this.say('CO-DRIVER', 'Split ' + (i + 1) + ': ' + fmt(r.time) + (g === 0 ? ' — fastest so far!' : ' — ' + (g > 0 ? '+' : '') + g.toFixed(1) + ' on the best'), g <= 0 ? 'good' : 'warn');
            }
          } else break;
        }

        // pace note delivery for the player
        if (r.isPlayer) {
          while (r.notesIdx < this.stage.segs.length &&
                 this.stage.segs[r.notesIdx].start < r.dist + Math.max(90, r.speed * 4.2)) {
            const s = this.stage.segs[r.notesIdx];
            this.notes.push({ txt: s.note, d: s.start, sev: s.sev, haz: s.haz });
            r.notesIdx++;
          }
          if (r.trace.length === 0 || r.dist - r.trace[r.trace.length - 1].d > 60)
            r.trace.push({ d: r.dist, v: r.speed * 3.6 });
        }

        // AI decision making
        if (!r.isPlayer && Math.random() < 0.004) this.aiThink(r);

        // finish
        if (r.dist >= this.stage.length) {
          r.dist = this.stage.length;
          r.finished = true;
          r.stageTime = r.time + r.penalty;
          const rank = this.runners.filter(x => x.finished).length;
          if (r.isPlayer) {
            this.say('CO-DRIVER', 'Stage finish! ' + fmt(r.stageTime) + '. Well driven.', 'good');
          }
          this.log(r.crew.driver + ' finishes the stage in ' + fmt(r.stageTime), rank === 1 ? 'good' : 'info');
        }
      }

      if (alive === 0) this.done = true;
    }

    aiThink(r) {
      let want = r.aiPace();

      // championship-style adaptation within the rally
      const pos = this.event.standingsPos(r.entry);
      const frac = r.dist / this.stage.length;
      if (this.stage.power && frac > 0.4) want = Math.min(4, want + 1);
      if (pos <= 2 && this.stage.index >= this.event.stages.length - 2) want = Math.max(1, want - 1);
      if (r.wear > 0.82) want = Math.max(0, want - 1);
      if (r.temp > 115) want = Math.max(0, want - 1);
      if (r.punctured) want = Math.max(0, want - 2);
      const health = Math.min(r.dmg.susp, r.dmg.steer, r.dmg.engine);
      if (health < 45) want = Math.max(0, want - 1);
      if (health < 20) want = 0;
      if (r.confidence < 0.72) want = Math.max(0, want - 1);
      r.pace = want;

      // AI puncture decision
      if (r.punctured && r.stopFor <= 0 && !r._wheelDone) {
        const remaining = this.stage.length - r.dist;
        if (remaining > 6000 && Math.random() < 0.6) {
          r._wheelDone = true; r.punctured = false;
          r.stopFor = 78 + Math.random() * 40;
          r.stopReason = 'Changing a wheel';
          r.wear = Math.max(0, r.wear - 0.25);
          this.log(r.crew.driver + ' stops to change a wheel', 'warn');
        } else r._wheelDone = true;
      }
    }

    /* gap of runner at official split index vs best */
    gapAtSplit(r, i) {
      let best = Infinity;
      for (const o of this.runners) if (o.splitTimes[i] !== undefined) best = Math.min(best, o.splitTimes[i]);
      return r.splitTimes[i] - best;
    }

    /* live virtual leaderboard */
    board() {
      const rows = this.runners.map(r => {
        const m = Math.max(0, Math.min(r.marker - 1, r.samples.length - 1));
        let gap = null;
        if (m >= 1 && r.samples[m] >= 0 && this.bestAt[m] >= 0) gap = r.samples[m] - this.bestAt[m];
        return {
          r, gap,
          key: r.retired ? 1e9 : (r.finished ? (r.stageTime) : 1e6),
          done: r.finished, out: r.retired,
          progress: r.dist / this.stage.length
        };
      });
      // finished cars ranked by real time, then running cars by virtual gap
      const fin = rows.filter(x => x.done && !x.out).sort((a, b) => a.r.stageTime - b.r.stageTime);
      const run = rows.filter(x => !x.done && !x.out).sort((a, b) => (a.gap ?? 999) - (b.gap ?? 999));
      const out = rows.filter(x => x.out);
      const all = [...fin, ...run, ...out];
      const leadTime = fin.length ? fin[0].r.stageTime : null;
      all.forEach((x, i) => {
        x.pos = i + 1;
        x.display = x.out ? 'OUT'
          : x.done ? (i === 0 ? fmt(x.r.stageTime) : '+' + (x.r.stageTime - fin[0].r.stageTime).toFixed(1))
          : (x.gap === null ? '—' : (x.gap <= 0.049 ? 'FASTEST' : '+' + x.gap.toFixed(1)));
      });
      return all;
    }

    results() {
      const fin = this.runners.filter(r => r.finished).sort((a, b) => a.stageTime - b.stageTime);
      const out = this.runners.filter(r => !r.finished);
      return { fin, out };
    }
  }

  function fmt(sec) {
    if (sec === null || sec === undefined || !isFinite(sec)) return '—';
    const neg = sec < 0; sec = Math.abs(sec);
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return (neg ? '-' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }
  function fmtLong(sec) {
    if (!isFinite(sec)) return '—';
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  return { Simulation, Runner, COMPONENTS, fmt, fmtLong, DT, MARKER, clamp };
})();
