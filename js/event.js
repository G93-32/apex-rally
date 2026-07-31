/* ============================================================
   event.js : a rally weekend — entry list, running order,
   weather, service park and overall classification.
   ============================================================ */

const EVENT = (() => {

  const clamp = SIM.clamp;

  const CONDITIONS = {
    dry:    { label:'Dry & bright',   icon:'☀',  grip:1.020, vis:1.00, rain:0.00 },
    cloud:  { label:'Overcast',       icon:'☁',  grip:1.000, vis:0.96, rain:0.00 },
    damp:   { label:'Damp patches',   icon:'🌫', grip:0.962, vis:0.92, rain:0.28 },
    rain:   { label:'Steady rain',    icon:'🌧', grip:0.922, vis:0.82, rain:0.72 },
    storm:  { label:'Heavy rain',     icon:'⛈',  grip:0.878, vis:0.68, rain:1.00 },
    fog:    { label:'Thick fog',      icon:'🌁', grip:0.972, vis:0.48, rain:0.20 },
    snowf:  { label:'Falling snow',   icon:'❄',  grip:0.944, vis:0.66, rain:0.15 },
    ice:    { label:'Black ice risk', icon:'🧊', grip:0.872, vis:0.86, rain:0.10 }
  };
  const TIMES = ['08:12', '10:45', '13:20', '15:05', '17:40', '20:15'];

  class RallyEvent {
    constructor(rally, playerCrewId, playerName, eraId) {
      this.rally = rally;
      this.era = DATA.ERAS[eraId || 'rally1'];
      this.stages = rally.stages.map((s, i) => STAGE.build(rally, s, i));
      this.idx = 0;
      this.finished = false;
      this.serviceAfter = [1, 3];      // service park follows these stage indices
      this.wire = [];

      this.entries = this.era.entries.map((en, i) => {
        const c = DATA.CREWS.find(x => x.id === en.crew);
        const isPlayer = c.id === playerCrewId;
        const crew = Object.assign({}, c);
        crew.team = en.team;
        crew.num = en.num;
        if (isPlayer && playerName) crew.driver = playerName;
        return {
          crew, isPlayer, num: en.num,
          machine: DATA.CARS[en.car],
          car: DATA.CARS[en.car],
          tyre: rally.tyres[Math.min(1, rally.tyres.length - 1)],
          setup: { susp:'bal', diff:'mid', gear:'mid', notes:'bal' },
          dmg: { engine:100, gearbox:100, susp:100, steer:100, cool:100, body:100 },
          stamina: 1, confidence: 0,
          roadPos: i + 1,
          total: 0, stageTimes: [], penalty: 0,
          out: false, restarted: 0,
          bestStages: 0
        };
      });
      this.player = this.entries.find(e => e.isPlayer);
      this.rollWeather();
    }

    get stage() { return this.stages[this.idx]; }
    get isService() { return this.serviceAfter.includes(this.idx - 1) && this.idx > 0; }
    get secondPass() { return this.idx >= 3; }

    /* ---------- weather ---------- */
    rollWeather() {
      const w = this.rally.weather;
      const r = Math.random();
      let key;
      if (this.rally.surface === 'snow') key = r < 0.45 ? 'snowf' : r < 0.75 ? 'cloud' : r < 0.9 ? 'dry' : 'ice';
      else if (r < w.rainChance * 0.45) key = 'storm';
      else if (r < w.rainChance) key = 'rain';
      else if (r < w.rainChance + w.fogChance * 0.7) key = 'fog';
      else if (r < w.rainChance + w.fogChance * 0.7 + 0.18) key = 'damp';
      else if (w.base === 'cold' && Math.random() < w.snowChance) key = 'ice';
      else key = Math.random() < 0.55 ? 'dry' : 'cloud';

      const c = CONDITIONS[key];
      const night = this.idx === 0 && this.rally.id === 'montecarlo' || this.idx === 5 && Math.random() < 0.25;
      this.weather = {
        key, label: c.label + (night ? ' · night stage' : ''), icon: night ? '🌙' : c.icon,
        grip: c.grip * (night ? 0.99 : 1),
        vis: c.vis * (night ? 0.78 : 1),
        rain: c.rain,
        tempC: this.rally.weather.tempC + Math.round((Math.random() - 0.5) * 6),
        night,
        changing: Math.random() < 0.42,
        trend: Math.random() < 0.5 ? 'worse' : 'better',
        time: TIMES[this.idx % TIMES.length]
      };
      this.forecast = this.weather.changing
        ? (this.weather.trend === 'worse' ? 'Deteriorating — expect it to be worse in the second half.'
                                          : 'Improving — the road should come to you late in the stage.')
        : 'Stable through the stage.';
    }

    /* ---------- running order ----------
       Day one runs in seeded order, later stages run in reverse
       classification so the leaders sweep the loose gravel.         */
    setRoadOrder() {
      if (this.idx === 0) return;
      const sorted = [...this.entries].filter(e => !e.out).sort((a, b) => a.total - b.total);
      const outs = this.entries.filter(e => e.out);
      const order = this.idx < 3 ? sorted : sorted;   // leaders first on the road
      order.forEach((e, i) => e.roadPos = i + 1);
      outs.forEach((e, i) => e.roadPos = order.length + i + 1);
    }

    standingsPos(entry) {
      const s = this.standings();
      const i = s.findIndex(x => x.e === entry);
      return i < 0 ? 99 : i + 1;
    }

    standings() {
      const live = this.entries.filter(e => !e.out).map(e => ({ e, total: e.total + e.penalty }));
      live.sort((a, b) => a.total - b.total);
      const out = this.entries.filter(e => e.out).map(e => ({ e, total: Infinity }));
      const all = [...live, ...out];
      all.forEach((x, i) => { x.pos = i + 1; x.gap = i === 0 || !isFinite(x.total) ? 0 : x.total - all[0].total; });
      return all;
    }

    /* ---------- apply a completed stage ---------- */
    commitStage(sim) {
      const st = this.stage;
      const res = sim.results();
      const winner = res.fin[0];

      for (const r of sim.runners) {
        const e = r.entry;
        e.dmg = r.dmg;
        e.stamina = clamp(r.stamina + 0.16, 0.5, 1);
        e.tyreWearEnd = r.wear;
        if (r.finished) {
          e.stageTimes[this.idx] = r.stageTime;
          e.total += r.stageTime;
          e.confidence = clamp((r.confidence - 0.9) * 1.2, -0.5, 0.5);
          if (winner && r === winner) e.bestStages++;
        } else {
          // did not finish the stage — Super Rally restart with a penalty
          e.stageTimes[this.idx] = null;
          e.dnfStage = this.idx;
          e.out = false;
          e.restarted++;
          const pen = 600;
          const notional = st.refTime * 1.06;
          e.total += notional + pen;
          e.penaltyNote = 'Super Rally +10:00';
          e.confidence = -0.4;
          // the car comes back rebuilt but not perfect
          e.dmg = { engine:82, gearbox:84, susp:76, steer:80, cool:86, body:60 };
          if (e.restarted >= 3) { e.out = true; }
        }
      }

      // stage wire summary
      if (winner) {
        this.wire.push({
          stage: st.name,
          txt: winner.crew.driver + ' takes ' + st.name + ' in ' + SIM.fmt(winner.stageTime),
          kind: 'good'
        });
      }
      this.idx++;
      if (this.idx >= this.stages.length) { this.finished = true; }
      else { this.rollWeather(); this.setRoadOrder(); }
      return res;
    }

    /* ---------- championship points, WRC scale ---------- */
    points() {
      const PTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
      const PWR = [5, 4, 3, 2, 1];
      const table = new Map();
      this.standings().forEach((x, i) => {
        if (x.e.out || !isFinite(x.total)) { table.set(x.e, { fin: 0, pwr: 0, pos: x.pos }); return; }
        table.set(x.e, { fin: PTS[i] || 0, pwr: 0, pos: x.pos });
      });
      // Power Stage — the closing stage awards bonus points to the fastest five
      const last = this.stages.length - 1;
      const times = this.entries
        .filter(e => e.stageTimes[last] != null)
        .sort((a, b) => a.stageTimes[last] - b.stageTimes[last]);
      times.slice(0, 5).forEach((e, i) => {
        const t = table.get(e); if (t) t.pwr = PWR[i];
      });
      table.forEach(v => v.total = v.fin + v.pwr);
      return table;
    }

    manufacturers() {
      const pts = this.points();
      const m = new Map();
      this.entries.forEach(e => {
        const key = e.crew.team;
        const p = pts.get(e);
        m.set(key, (m.get(key) || 0) + (p ? p.total : 0));
      });
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    }

    /* ---------- service park ---------- */
    serviceBudget() { return 45; }

    repairCost(entry, compId) {
      const comp = SIM.COMPONENTS.find(c => c.id === compId);
      const missing = (100 - entry.dmg[compId]) / 100;
      return Math.round(comp.fix * missing * 10) / 10;
    }

    /* tyres and setup — every stage, costs nothing, no spanners involved */
    aiStrategy() {
      for (const e of this.entries) {
        if (e.isPlayer) continue;
        e.tyre = this.aiTyre(e);
        e.setup = this.aiSetup(e);
      }
    }

    /* actual repairs — only in the service park, on the same clock the
       player is fighting. Previously this ran before every stage, which
       quietly rebuilt every rival's car six times a rally. */
    autoServiceAI() {
      for (const e of this.entries) {
        if (e.isPlayer) continue;
        let budget = this.serviceBudget();
        const order = SIM.COMPONENTS
          .map(c => ({ c, cost: this.repairCost(e, c.id), miss: 100 - e.dmg[c.id] }))
          .sort((a, b) => b.miss - a.miss);
        for (const o of order) {
          if (o.miss < 4) continue;
          if (o.cost <= budget) { budget -= o.cost; e.dmg[o.c.id] = 100; }
          else { const part = budget / o.cost; e.dmg[o.c.id] = clamp(e.dmg[o.c.id] + (100 - e.dmg[o.c.id]) * part, 0, 100); budget = 0; }
          if (budget <= 0.2) break;
        }
      }
    }

    aiTyre(e) {
      const avail = this.rally.tyres;
      const w = this.weather, st = this.stage;
      const err = Math.random() < 0.10;         // teams get it wrong sometimes
      let want;
      if (st.surf === 'snow') want = 'snow';
      else if (st.surf === 'tarmac') want = w.rain > 0.5 ? 'twet' : (w.rain > 0.2 ? 'thard' : (Math.random() < 0.5 ? 'tsoft' : 'thard'));
      else {
        if (st.def.rough > 0.82 && avail.includes('xtreme') && Math.random() < 0.4) want = 'xtreme';
        else if (w.rain > 0.4) want = 'gsoft';
        else if (st.def.rough > 0.7) want = 'ghard';
        else want = Math.random() < 0.55 ? 'gmed' : 'gsoft';
      }
      if (err) {
        // a wrong call, but never a wrong *surface* — no team turns up on
        // gravel tyres for a tarmac stage
        const same = avail.filter(id => DATA.TYRES[id].surf === DATA.TYRES[want].surf);
        if (same.length) want = same[Math.floor(Math.random() * same.length)];
      }
      return avail.includes(want) ? want : avail[0];
    }

    aiSetup(e) {
      const d = this.stage.def;
      return {
        susp: d.rough > 0.7 ? 'soft' : d.rough < 0.35 ? 'stiff' : 'bal',
        diff: this.stage.surf === 'tarmac' ? (Math.random() < 0.6 ? 'open' : 'mid') : (d.twist > 0.6 ? 'lock' : 'mid'),
        gear: d.speed > 0.75 ? 'long' : d.speed < 0.55 ? 'short' : 'mid',
        notes: e.crew.aggression > 0.75 ? 'agg' : e.crew.aggression < 0.5 ? 'safe' : 'bal'
      };
    }
  }

  return { RallyEvent, CONDITIONS };
})();
