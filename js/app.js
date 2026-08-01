/* ============================================================
   app.js : screens, rendering and the live stage loop
   ============================================================ */

const APP = (() => {
  const $  = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const fmt = SIM.fmt, fmtLong = SIM.fmtLong;
  const clamp = SIM.clamp;

  const S = {
    rally: null, crewId: null, name: '', era: 'rally1',
    event: null, sim: null,
    rate: 8, running: false, follow: true, view: 'onboard',
    raf: 0, last: 0, acc: 0, uiAcc: 0,
    map: null, sound: false, countdown: 0
  };

  /* ---------------- screen routing ---------------- */
  function go(id) {
    $$('.screen').forEach(s => s.classList.remove('active'));
    $('#screen-' + id).classList.add('active');
    window.scrollTo(0, 0);
  }

  /* ================================================================
     TITLE + HOW
     ================================================================ */
  function initTitle() {
    $('#btn-new').onclick = () => { AUDIO.sfx.click(); renderRallies(); go('rally'); };
    $('#btn-how').onclick = () => { renderHow(); go('how'); };
    $('#btn-sound').onclick = e => {
      S.sound = !S.sound;
      AUDIO.enable(S.sound);
      e.target.textContent = 'SOUND: ' + (S.sound ? 'ON' : 'OFF');
      if (S.sound) AUDIO.sfx.go();
    };
    $$('[data-goto]').forEach(b => b.onclick = () => go(b.dataset.goto));
  }

  function renderHow() {
    const cards = [
      ['The stage is the whole game', 'There is no career, no contracts and no sponsors. You pick a rally, pick a crew and drive six stages against eleven others. Everything you decide is decided in the ninety seconds before the start, or on the radio while the car is moving.'],
      ['Roads are built, not drawn', 'Every stage is generated from its own blueprint — how fast it flows, how tight it twists, how badly it will beat the car up. The same stage always builds the same road, so learning Ouninpohja actually means something.'],
      ['Live timing is virtual', 'Crews leave at two-minute intervals, so nobody is racing wheel to wheel. The timing screen compares everyone at the same point on the road, exactly like a real rally broadcast. <span class="k">FASTEST</span> means nobody has been quicker to where you are now.'],
      ['Pace is a gamble', 'Five instructions, from <span class="k">NURSE IT</span> to <span class="k">ATTACK</span>. End to end that is about eleven per cent in target speed — less than that in stage time, since the car still has to slow down for the corners — against roughly twelve times the risk of an incident. The tyres and the water temperature both notice. Any instruction can put you in a ditch; ATTACK just does it far more often.'],
      ['Damage carries', 'A bent steering rack stays bent until service, and service is forty-five minutes long. You will not fix everything. Decide what actually costs you time on the stages that are left.'],
      ['You can always restart', 'Crash out and the car is rebuilt overnight under Super Rally rules: you rejoin the next stage with a ten minute penalty. The rally is over as a contest, but the stage times still count.'],
      ['Two eras', 'Run the current <span class="k">Rally1</span> field — GR Yaris, i20 N and Puma, hybrid-assisted and hard to break — or the 1986 <span class="k">Group B</span> entry list, where the quattro S1, Delta S4 and 205 T16 are quicker on the really fast roads and roughly twice as likely to break, burn or crash.'],
      ['Two views', '<span class="k">ONBOARD</span> builds the road ahead out of the same segment data the simulation drives on, so the corner you see is the corner you are being timed through. <span class="k">TRACKER</span> is the overhead map with every crew\'s position on it.'],
      ['Controls', '<span class="k">1–5</span> set the pace instruction · <span class="k">C</span> toggles cutting corners · <span class="k">V</span> switches view · <span class="k">SPACE</span> pauses · <span class="k">F</span> follows your car · <span class="k">[</span> and <span class="k">]</span> change simulation speed.'],
      ['Sound', 'Everything you hear is synthesised live from the car\'s state — firing frequency from the actual engine (five cylinders in the Audi, a V6 in the Metro 6R4), turbo spool, anti-lag banging on the overrun, straight-cut gearbox whine, gravel under the arches and wind over the roof. No audio files at all. Headphones, ideally.']
    ];
    $('#how-body').innerHTML = cards.map(c =>
      `<div class="how-card"><h4>${c[0]}</h4><p>${c[1]}</p></div>`).join('');
  }

  /* ================================================================
     RALLY SELECT
     ================================================================ */
  function renderRallies() {
    /* --- era picker --- */
    const ep = $('#era-picker'); ep.innerHTML = '';
    Object.values(DATA.ERAS).forEach(era => {
      const cars = [...new Set(era.entries.map(e => DATA.CARS[e.car].name))];
      const c = el('div', 'era-card' + (S.era === era.id ? ' on' : ''));
      c.innerHTML = `<div class="ey">${era.years}</div><h3>${era.name}</h3><p>${era.blurb}</p>
        <div class="cars">${cars.map(n => `<span>${n}</span>`).join('')}</div>`;
      c.onclick = () => { S.era = era.id; AUDIO.sfx.click(); renderRallies(); };
      ep.appendChild(c);
    });

    const g = $('#rally-grid'); g.innerHTML = '';
    DATA.RALLIES.forEach(r => {
      const km = r.stages.reduce((a, s) => a + s.km, 0).toFixed(1);
      const c = el('div', 'rally-card');
      c.innerHTML = `
        <div class="flag">${r.flag}</div>
        <h3>${r.name}</h3>
        <div class="loc">${r.country}</div>
        <p>${r.blurb}</p>
        <div class="rc-tags">
          <span class="tag surf-${r.surface}">${r.surface}</span>
          <span class="tag">${r.stages.length} stages</span>
          <span class="tag">${km} km</span>
          <span class="tag">${r.weather.tempC}°C</span>
        </div>`;
      c.onclick = () => { AUDIO.sfx.click(); S.rally = r; renderCrews(); go('crew'); };
      g.appendChild(c);
    });
  }

  /* ================================================================
     CREW SELECT
     ================================================================ */
  function renderCrews() {
    const era = DATA.ERAS[S.era];
    const list = $('#crew-list'); list.innerHTML = '';
    era.entries.forEach(en => {
      const c = DATA.CREWS.find(x => x.id === en.crew);
      const car = DATA.CARS[en.car];
      const row = el('div', 'crew-row' + (S.crewId === c.id ? ' sel' : ''));
      row.innerHTML = `<div class="num">${en.num}</div>
        <div><div class="nm"><span class="livery-dot" style="background:${car.col};box-shadow:inset -3px 0 0 ${car.col2}"></span>${c.driver}</div>
        <div class="tm">${en.team} · ${car.name}</div></div>
        <div class="nat">${c.nat}</div>`;
      row.onclick = () => { S.crewId = c.id; AUDIO.sfx.click(); renderCrews(); };
      list.appendChild(row);
    });
    if (!S.crewId || !era.entries.some(e => e.crew === S.crewId)) S.crewId = era.entries[6].crew;
    const en = era.entries.find(e => e.crew === S.crewId);
    const c = DATA.CREWS.find(x => x.id === S.crewId);
    const car = DATA.CARS[en.car];
    const stat = (l, v) => `<div class="stat"><div class="lbl">${l}</div><div class="bar"><i style="width:${(v - 60) / 40 * 100}%"></i></div><div class="val">${v}</div></div>`;
    $('#crew-detail').innerHTML = `
      <div class="cd-name"><span class="num-badge">${en.num}</span>${c.driver}</div>
      <div class="cd-sub">${c.codriver} · ${c.nat} · ${en.team}</div>
      <div class="cd-bio">“${c.bio}”</div>
      ${stat('Pace', c.pace)}${stat('Consistency', c.consistency)}${stat('Tyre care', c.tyreCare)}
      ${stat('Mechanical', c.mechanical)}${stat('Adaptability', c.adaptability)}
      <div class="panel-title mt">Machinery <span class="pt-note">${car.cls} · ${era.years}</span></div>
      ${carSvg(car, 118)}
      <div class="kv"><span class="k">Car</span><span class="v">${car.name}</span></div>
      <div class="kv"><span class="k">Power</span><span class="v">${car.power}</span></div>
      <div class="kv"><span class="k">Handling</span><span class="v">${car.handling}</span></div>
      <div class="kv"><span class="k">Durability</span><span class="v">${car.durability}</span></div>
      <div class="kv"><span class="k">Risk of breakage</span><span class="v">${car.risk >= 1.3 ? 'Very high' : car.risk >= 1.15 ? 'High' : car.risk >= 1.0 ? 'Normal' : 'Low'}</span></div>
      <div class="kv"><span class="k">Engine</span><span class="v">${car.sound.cyl}-cyl${car.sound.turbo > 0.5 ? ' turbo' : car.sound.turbo > 0 ? ' supercharged' : ' naturally aspirated'}${car.hybrid ? ' + hybrid' : ''}</span></div>
      <div class="namefield">
        <label>Driver name on the door</label>
        <input id="drv-name" maxlength="22" value="${S.name || c.driver}">
      </div>
      <div class="row-end"><button class="btn big" id="btn-begin">ENTER THE RALLY</button></div>`;
    $('#btn-begin').onclick = () => {
      S.name = $('#drv-name').value.trim() || c.driver;
      S.event = new EVENT.RallyEvent(S.rally, S.crewId, S.name, S.era);
      AUDIO.sfx.go();
      showHub();
    };
  }

  /* a top-down silhouette used for machinery previews and damage readouts */
  function carSvg(car, h, dmg) {
    const c1 = car.col, c2 = car.col2;
    const zone = (id, x, y, w, hh, rx) => {
      let fill = 'rgba(255,255,255,.06)', stroke = 'rgba(255,255,255,.12)';
      if (dmg) {
        const v = dmg[id];
        const col = v > 75 ? '95,224,160' : v > 45 ? '255,200,87' : '255,77,77';
        fill = `rgba(${col},${(1 - v / 100) * 0.75 + 0.10})`;
        stroke = `rgba(${col},.85)`;
      }
      return `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="${rx || 3}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`;
    };
    const gid = 'lv-' + car.name.replace(/[^a-z0-9]/gi, '');
    return `<svg class="carsvg" viewBox="0 0 120 210" preserveAspectRatio="xMidYMid meet">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="${c1}"/><stop offset="52%" stop-color="${c1}"/>
        <stop offset="53%" stop-color="${c2}"/><stop offset="60%" stop-color="${c2}"/>
        <stop offset="61%" stop-color="${c1}"/><stop offset="100%" stop-color="${c1}"/>
      </linearGradient></defs>
      <rect x="8" y="26" width="16" height="34" rx="4" fill="#12181e"/><rect x="96" y="26" width="16" height="34" rx="4" fill="#12181e"/>
      <rect x="8" y="150" width="16" height="34" rx="4" fill="#12181e"/><rect x="96" y="150" width="16" height="34" rx="4" fill="#12181e"/>
      <path d="M22 30 Q60 8 98 30 L104 120 Q104 190 60 200 Q16 190 16 120 Z" fill="url(#${gid})" stroke="rgba(0,0,0,.5)" stroke-width="2"/>
      <path d="M32 52 Q60 40 88 52 L84 86 L36 86 Z" fill="rgba(10,16,22,.85)"/>
      <rect x="34" y="96" width="52" height="40" rx="4" fill="rgba(10,16,22,.6)"/>
      <path d="M18 176 h84 l6 16 h-96 z" fill="rgba(15,20,26,.9)"/>
      ${zone('engine', 30, 14, 60, 26, 5)}
      ${zone('cool',   44, 2,  32, 12, 3)}
      ${zone('steer',  26, 60, 68, 20, 4)}
      ${zone('gearbox',40, 118, 40, 26, 4)}
      ${zone('susp',   10, 96, 12, 60, 3)}
      ${zone('susp',   98, 96, 12, 60, 3)}
      ${zone('body',   24, 168, 72, 26, 4)}
    </svg>`;
  }

  /* ================================================================
     HUB
     ================================================================ */
  function showHub() {
    const ev = S.event;
    if (ev.finished) return showFinal();
    const done = ev.idx;
    $('#hub-head').innerHTML = `
      <div>
        <div class="hub-title">${ev.rally.flag} ${ev.rally.name}</div>
        <div class="hub-meta">${ev.rally.country} · ${ev.rally.surface} · stage ${Math.min(done + 1, ev.stages.length)} of ${ev.stages.length}</div>
      </div>
      <div class="stg-chips">
        <div class="chip"><div class="cl">Your position</div><div class="cv">${done ? ordinal(ev.standingsPos(ev.player)) : '—'}</div></div>
        <div class="chip"><div class="cl">Stage wins</div><div class="cv">${ev.player.bestStages}</div></div>
        <div class="chip"><div class="cl">Next weather</div><div class="cv">${ev.weather.icon} ${ev.weather.tempC}°</div></div>
      </div>`;

    const sl = $('#hub-stages'); sl.innerHTML = '';
    ev.stages.forEach((st, i) => {
      const t = ev.player.stageTimes[i];
      const winner = bestOfStage(ev, i);
      const row = el('div', 'stage-row ' + (i < done ? 'done' : i === done ? 'next' : ''));
      row.innerHTML = `<div class="sn">SS${i + 1}</div>
        <div><div class="sname">${st.name}${st.power ? '<span class="pill power">POWER</span>' : ''}${ev.serviceAfter.includes(i) ? '<span class="pill svc">SERVICE AFTER</span>' : ''}</div>
             <div class="sdist">${st.km.toFixed(2)} km · ${st.surf}</div></div>
        <div class="stime">${i < done ? (t == null ? 'DNF' : fmt(t)) : '—'}</div>
        <div class="swin">${winner ? winner.crew.driver.split(' ').pop() : ''}</div>`;
      sl.appendChild(row);
    });

    renderStandings($('#hub-standings'), ev);

    $('#hub-wire').innerHTML = ev.wire.slice(-4).map(w => `<div class="${w.kind}">${w.txt}</div>`).join('')
      || `<div>${ev.rally.blurb}</div>`;

    const btn = $('#btn-next');
    btn.textContent = ev.isService ? 'ENTER SERVICE PARK' : (done === 0 ? 'BEGIN SS1' : 'NEXT STAGE — SS' + (done + 1));
    btn.onclick = () => { AUDIO.sfx.click(); ev.isService ? showService() : showPre(); };
    go('hub');
  }

  function bestOfStage(ev, i) {
    let best = null;
    ev.entries.forEach(e => {
      const t = e.stageTimes[i];
      if (t != null && (!best || t < best.t)) best = { t, crew: e.crew };
    });
    return best;
  }

  function renderStandings(node, ev, pts) {
    node.innerHTML = '';
    const st = ev.standings();
    st.forEach(x => {
      const e = x.e;
      const p = pts && pts.get(e);
      const r = el('div', 'st-row' + (e.isPlayer ? ' me' : '') + (x.pos === 1 ? ' p1' : '') + (e.out ? ' out' : ''));
      r.innerHTML = `<div class="p">${x.pos}</div>
        <div class="n"><span class="livery-dot" style="background:${e.machine.col};box-shadow:inset -3px 0 0 ${e.machine.col2}"></span>${e.crew.driver}<small>${e.crew.team} · ${e.machine.name}${e.penaltyNote ? ' · ' + e.penaltyNote : ''}</small></div>
        <div class="t">${isFinite(x.total) && x.total > 0 ? fmtLong(x.total) : '—'}</div>
        <div class="g">${p ? `<span style="color:var(--acc)">${p.total}</span>${p.pwr ? ' <span style="color:#ff6b2c;font-size:10px">+' + p.pwr + 'PS</span>' : ''}`
          : (x.pos === 1 ? '' : (isFinite(x.gap) && x.gap > 0 ? '+' + x.gap.toFixed(1) : ''))}</div>`;
      node.appendChild(r);
    });
  }

  /* ================================================================
     SERVICE
     ================================================================ */
  function showService() {
    const ev = S.event, p = ev.player;
    const budget = ev.serviceBudget();
    const plan = {};
    SIM.COMPONENTS.forEach(c => plan[c.id] = false);

    function used() { return SIM.COMPONENTS.reduce((a, c) => a + (plan[c.id] ? ev.repairCost(p, c.id) : 0), 0); }

    function draw() {
      const u = used(), left = budget - u;
      const bEl = $('#svc-budget');
      bEl.className = 'svc-budget' + (left < 0 ? ' over' : '');
      bEl.innerHTML = `TIME USED <b>${u.toFixed(1)}</b> / ${budget} MIN` +
        (left < 0 ? ` &nbsp;·&nbsp; PENALTY +${Math.ceil(-left) * 10}s` : '');
      const body = $('#service-body'); body.innerHTML = '';
      SIM.COMPONENTS.forEach(c => {
        const hp = p.dmg[c.id], cost = ev.repairCost(p, c.id);
        const col = hp > 75 ? '#5fe0a0' : hp > 45 ? '#ffc857' : '#ff4d4d';
        const item = el('div', 'svc-item' + (plan[c.id] ? ' fixed' : ''));
        item.innerHTML = `
          <div class="si-head"><span class="si-name">${c.name}</span><span class="si-pct" style="color:${col}">${Math.round(hp)}%</span></div>
          <div class="hp"><i style="width:${hp}%;background:${col}"></i></div>
          <div class="si-cost">${hp >= 99.5 ? 'NO WORK NEEDED' : 'FULL REPAIR · ' + cost.toFixed(1) + ' MIN'}</div>
          <button class="btn small ${plan[c.id] ? '' : 'ghost'}" ${hp >= 99.5 ? 'disabled' : ''}>${plan[c.id] ? 'SCHEDULED' : 'SCHEDULE REPAIR'}</button>`;
        item.querySelector('button').onclick = () => { plan[c.id] = !plan[c.id]; AUDIO.sfx.click(); draw(); };
        body.appendChild(item);
      });
    }
    draw();

    $('#btn-svc-done').onclick = () => {
      const over = used() - budget;
      SIM.COMPONENTS.forEach(c => { if (plan[c.id]) p.dmg[c.id] = 100; });
      if (over > 0) {
        p.penalty += Math.ceil(over) * 10;
        p.penaltyNote = 'Service penalty +' + Math.ceil(over) * 10 + 's';
      }
      p.stamina = clamp(p.stamina + 0.12, 0, 1);
      ev.autoServiceAI();
      AUDIO.sfx.click();
      showPre();
    };
    go('service');
  }

  /* ================================================================
     PRE-STAGE
     ================================================================ */
  function showPre() {
    const ev = S.event, st = ev.stage, p = ev.player, w = ev.weather;
    ev.aiStrategy();          // rivals pick tyres and setup — no spanners outside service

    $('#pre-head').innerHTML = `
      <div>
        <div class="pre-title">SS${st.index + 1} · ${st.name}</div>
        <div class="pre-sub">${ev.rally.name} · ${st.km.toFixed(2)} km · ${st.surf} · start ${w.time}${st.power ? ' · POWER STAGE' : ''}</div>
      </div>
      <div class="stg-chips">
        <div class="chip"><div class="cl">Conditions</div><div class="cv">${w.icon} ${w.label}</div></div>
        <div class="chip"><div class="cl">Air temp</div><div class="cv">${w.tempC}°C</div></div>
        <div class="chip"><div class="cl">Road position</div><div class="cv">${p.roadPos}${st.surf === 'gravel' ? (ev.secondPass ? ' · swept' : ' · loose') : ''}</div></div>
      </div>`;

    /* --- road book --- */
    const corners = st.segs.filter(s => s.kind === 'corner');
    const hair = corners.filter(s => s.sev === 1).length;
    const fast = corners.filter(s => s.sev >= 5).length;
    const haz = st.segs.filter(s => s.haz).length;
    const jumps = st.segs.filter(s => s.haz === 'jump' || s.haz === 'crest').length;
    $('#pre-road').innerHTML = `
      <svg class="roadprofile" viewBox="${st.viewBox}" preserveAspectRatio="xMidYMid meet">
        <path d="${st.path}" fill="none" stroke="#1d2a36" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${st.path}" fill="none" stroke="${ev.rally.palette.road}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        ${st.splits.map(d => { const pt = STAGE.pointAt(st, d); return `<circle cx="${pt.x}" cy="${pt.y}" r="7" fill="none" stroke="#5fb0ff" stroke-width="2.5"/>`; }).join('')}
        ${(() => { const a = STAGE.pointAt(st, 0), b = STAGE.pointAt(st, st.length);
          return `<circle cx="${a.x}" cy="${a.y}" r="9" fill="#d7ff3e"/><circle cx="${b.x}" cy="${b.y}" r="9" fill="#ff6b2c"/>`; })()}
      </svg>
      <div class="kv"><span class="k">Distance</span><span class="v">${st.km.toFixed(2)} km</span></div>
      <div class="kv"><span class="k">Corners</span><span class="v">${corners.length} · ${hair} hairpins · ${fast} flat-out</span></div>
      <div class="kv"><span class="k">Hazards called</span><span class="v">${haz} · ${jumps} crests &amp; jumps</span></div>
      <div class="kv"><span class="k">Splits</span><span class="v">${st.splits.length} intermediate</span></div>
      <div class="kv"><span class="k">Character</span><span class="v">${charWord(st.def)}</span></div>
      <div class="kv"><span class="k">Est. winning time</span><span class="v">${fmt(st.refTime * 0.96)}</span></div>
      ${st.blurbNote ? `<div class="advice" style="margin-top:14px"><div class="quote">${st.blurbNote}</div></div>` : ''}`;

    /* --- tyres --- */
    function drawTyres() {
      const g = $('#pre-tyres'); g.innerHTML = '';
      ev.rally.tyres.forEach(id => {
        const t = DATA.TYRES[id];
        const d = el('div', 'tyre' + (p.tyre === id ? ' sel' : ''));
        d.innerHTML = `<div class="tn"><span>${t.name}</span><span>${t.icon}</span></div>
          <div class="td">GRIP ${(t.grip * 100).toFixed(0)} · WEAR ${(t.wear * 100).toFixed(0)} · WET ${(t.wet * 100).toFixed(0)}</div>`;
        d.onclick = () => { p.tyre = id; AUDIO.sfx.click(); drawTyres(); drawAdvice(); };
        g.appendChild(d);
      });
    }
    drawTyres();

    /* --- setup --- */
    const setupNode = $('#pre-setup');
    function drawSetup() {
      setupNode.innerHTML = '';
      [['susp', 'Suspension'], ['diff', 'Differential'], ['gear', 'Gearing'], ['notes', 'Pace notes']].forEach(([key, label]) => {
        const row = el('div', 'setup-row');
        const opts = DATA.SETUP[key];
        row.innerHTML = `<div class="sr-label">${label}</div><div class="seg-ctl"></div><div class="setup-desc"></div>`;
        const ctl = row.querySelector('.seg-ctl');
        opts.forEach(o => {
          const b = el('button', p.setup[key] === o.id ? 'on' : '', o.name);
          b.onclick = () => { p.setup[key] = o.id; AUDIO.sfx.click(); drawSetup(); drawAdvice(); };
          b.onmouseenter = () => row.querySelector('.setup-desc').textContent = o.desc;
          ctl.appendChild(b);
        });
        row.querySelector('.setup-desc').textContent = opts.find(o => o.id === p.setup[key]).desc;
        setupNode.appendChild(row);
      });
    }
    drawSetup();

    /* --- engineer advice --- */
    function drawAdvice() {
      const d = st.def, t = DATA.TYRES[p.tyre];
      const lines = [];
      lines.push(d.rough > 0.78 ? 'This road is <b>brutal</b> — expect to be picking rocks out of the suspension.'
               : d.rough < 0.35 ? 'The surface is <b>smooth</b>, so we can run the car low and stiff.'
               : 'Surface is <b>average</b> for this rally.');
      lines.push(d.speed > 0.82 ? 'Very <b>fast</b> stage — long ratios and bravery over the crests.'
               : d.speed < 0.55 ? 'It is <b>slow and technical</b>. Traction out of the hairpins is everything.'
               : 'A <b>mixed rhythm</b> stage, nothing extreme either way.');
      if (w.rain > 0.5) lines.push('It is <b>wet</b> out there. Anything with a hard compound will simply not switch on.');
      if (w.vis < 0.7) lines.push('<b>Visibility is poor.</b> The notes matter more than the eyes today.');
      if (st.surf === 'gravel' && !ev.secondPass && p.roadPos <= 3) lines.push('You run <b>early on the road</b> and will sweep the loose gravel for everyone behind. Expect to lose a few tenths a kilometre.');
      if (st.surf === 'gravel' && ev.secondPass && p.roadPos <= 3) lines.push('Second pass — the line is <b>swept clean</b>. This is your chance.');

      let tyreVerdict;
      if (st.surf === 'snow' && t.id !== 'snow') tyreVerdict = 'Those are not snow tyres. This will be an <b>ordeal</b>.';
      else if (t.surf !== st.surf && st.surf !== 'snow') tyreVerdict = 'Wrong surface compound — we will be <b>nowhere</b>.';
      else if (w.rain > 0.5 && t.wet < 0.95) tyreVerdict = 'In this rain that compound is a <b>gamble</b>.';
      else if (d.rough > 0.8 && t.wear > 1.3) tyreVerdict = 'Softs on a stage this rough? They will be <b>dead</b> by the last split.';
      else if (d.rough > 0.8 && t.id === 'xtreme') tyreVerdict = 'Reinforced casings — slower, but they will <b>survive</b>.';
      else tyreVerdict = 'Tyre choice looks <b>sensible</b> for the conditions.';
      lines.push(tyreVerdict);

      const est = (st.refTime / (st.km)) ;
      $('#pre-advice').innerHTML = lines.map(l => '<div style="margin-bottom:9px">' + l + '</div>').join('') +
        `<div class="quote">${ev.forecast}</div>`;

      const cond = $('#pre-condition'); cond.innerHTML = '';
      SIM.COMPONENTS.forEach(c => {
        const hp = p.dmg[c.id];
        const col = hp > 75 ? '#5fe0a0' : hp > 45 ? '#ffc857' : '#ff4d4d';
        cond.appendChild(el('div', 'cond', `<div class="cn">${c.name}</div>
          <div class="hp"><i style="width:${hp}%;background:${col}"></i></div>
          <div class="cv" style="color:${col}">${Math.round(hp)}</div>`));
      });
      cond.appendChild(el('div', 'cond', `<div class="cn">Driver</div>
        <div class="hp"><i style="width:${p.stamina * 100}%;background:#5fb0ff"></i></div>
        <div class="cv">${Math.round(p.stamina * 100)}</div>`));
    }
    drawAdvice();

    $('#btn-start-stage').onclick = () => startStage();
    go('pre');
  }

  function charWord(d) {
    const w = [];
    w.push(d.speed > 0.8 ? 'very fast' : d.speed > 0.65 ? 'fast' : d.speed > 0.5 ? 'medium' : 'slow');
    w.push(d.twist > 0.75 ? 'very twisty' : d.twist > 0.55 ? 'twisty' : 'flowing');
    if (d.rough > 0.8) w.push('rough');
    if (d.jumps > 0.7) w.push('jumps');
    if (d.narrow > 0.85) w.push('narrow');
    return w.join(', ');
  }

  /* ================================================================
     LIVE STAGE
     ================================================================ */
  function startStage() {
    const ev = S.event;
    S.sim = new SIM.Simulation(ev, ev.stage);
    S.running = false; S.acc = 0; S.uiAcc = 0; S.countdown = 3.2; S._cdLast = null;
    buildMap();
    buildControls();
    renderLiveStatic();
    go('live');
    if (S.sound) AUDIO.enable(true);
    AUDIO.setCar(ev.player.machine);
    ONBOARD.init($('#onboard'), ev.stage, ev.rally);
    setView(S.view);
    drawHUD();                     // panels are populated before the lights go out
    $('#countdown').classList.add('on');
    S.last = performance.now();
    cancelAnimationFrame(S.raf);
    S.raf = requestAnimationFrame(loop);
    AUDIO.sfx.beep();
  }

  function buildMap() {
    const st = S.sim.stage, pal = S.event.rally.palette;
    const svg = $('#map');
    svg.setAttribute('viewBox', st.viewBox);
    svg.innerHTML = `
      <defs>
        <filter id="glow"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        <linearGradient id="roadg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${pal.road}" stop-opacity=".95"/>
          <stop offset="100%" stop-color="${pal.road}" stop-opacity=".55"/>
        </linearGradient>
      </defs>
      <g id="mapg">
        <path d="${st.path}" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${st.path}" fill="none" stroke="#141e28" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${st.path}" fill="none" stroke="url(#roadg)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
        <path id="travelled" d="${st.path}" fill="none" stroke="${pal.accent}" stroke-width="6" stroke-linecap="round"
              stroke-linejoin="round" opacity=".9" filter="url(#glow)"/>
        <g id="marks"></g>
        <g id="cars"></g>
      </g>`;
    const marks = svg.querySelector('#marks');
    st.splits.forEach((d, i) => {
      const p = STAGE.pointAt(st, d);
      marks.insertAdjacentHTML('beforeend',
        `<circle cx="${p.x}" cy="${p.y}" r="8" fill="none" stroke="#5fb0ff" stroke-width="2"/>
         <text x="${p.x + 12}" y="${p.y + 4}" fill="#5fb0ff" font-size="12" font-family="monospace">S${i + 1}</text>`);
    });
    const a = STAGE.pointAt(st, 0), b = STAGE.pointAt(st, st.length);
    marks.insertAdjacentHTML('beforeend',
      `<circle cx="${a.x}" cy="${a.y}" r="10" fill="#d7ff3e"/><text x="${a.x + 14}" y="${a.y + 5}" fill="#d7ff3e" font-size="13" font-family="monospace">START</text>
       <circle cx="${b.x}" cy="${b.y}" r="10" fill="#ff6b2c"/><text x="${b.x + 14}" y="${b.y + 5}" fill="#ff6b2c" font-size="13" font-family="monospace">FINISH</text>`);

    const cars = svg.querySelector('#cars');
    S.sim.runners.forEach((r, i) => {
      const me = r.isPlayer;
      const col = r.machine.col, col2 = r.machine.col2;
      cars.insertAdjacentHTML('beforeend',
        `<g class="carg" data-i="${i}">
           ${me ? '<circle r="14" fill="none" stroke="#d7ff3e" stroke-width="2" opacity=".9"><animate attributeName="r" values="11;16;11" dur="2s" repeatCount="indefinite"/></circle>' : ''}
           <circle r="${me ? 7 : 5.2}" fill="${col}" stroke="${me ? '#d7ff3e' : '#06090d'}" stroke-width="${me ? 2 : 1.4}"/>
           <circle r="${me ? 3 : 2.2}" fill="${col2}" opacity=".9"/>
           <text x="${me ? 17 : 9}" y="5" fill="${me ? '#d7ff3e' : '#7f93a6'}" font-size="${me ? 13 : 10}" font-family="monospace">${me ? 'YOU' : r.entry.num}</text>
         </g>`);
    });
    const tr = svg.querySelector('#travelled');
    S.map = { svg, cars: Array.from(cars.children), travelled: tr, len: tr.getTotalLength(), g: svg.querySelector('#mapg') };
    tr.style.strokeDasharray = S.map.len;
    tr.style.strokeDashoffset = S.map.len;
    S.viewCur = null;

    /* mini tracker shown in the corner of the onboard view */
    const mm = $('#minimap');
    mm.setAttribute('viewBox', st.viewBox);
    mm.innerHTML = `<path d="${st.path}" fill="none" stroke="#22323f" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>
      <path id="mm-done" d="${st.path}" fill="none" stroke="${pal.accent}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>
      <circle id="mm-me" r="20" fill="#d7ff3e"/>`;
    const md = mm.querySelector('#mm-done');
    S.mini = { done: md, len: md.getTotalLength(), me: mm.querySelector('#mm-me') };
    md.style.strokeDasharray = S.mini.len;
    md.style.strokeDashoffset = S.mini.len;
  }

  function setView(v) {
    S.view = v;
    $('.map-wrap').classList.toggle('onboard', v === 'onboard');
    $('#btn-view-onboard').classList.toggle('on', v === 'onboard');
    $('#btn-view-map').classList.toggle('on', v === 'map');
    if (v === 'onboard') ONBOARD.resize();
  }

  function buildControls() {
    const pb = $('#pace-btns'); pb.innerHTML = '';
    DATA.PACE.forEach(p => {
      const b = el('button', '', `${p.short}<span class="kbd">${p.id + 1}</span>`);
      b.dataset.p = p.id;
      b.onclick = () => setPace(p.id);
      pb.appendChild(b);
    });
    const tb = $('#tactic-btns'); tb.innerHTML = '';
    const cut = el('button', '', 'CUT<br>CORNERS'); cut.id = 'btn-cut';
    cut.onclick = () => { const r = S.sim.player; if (!r) return; r.cutting = !r.cutting; cut.classList.toggle('on', r.cutting);
      S.sim.say('CO-DRIVER', r.cutting ? 'Cutting the insides now — mind the rocks.' : 'Staying on the clean line.', r.cutting ? 'warn' : ''); AUDIO.sfx.click(); };
    const wheel = el('button', '', 'CHANGE<br>WHEEL'); wheel.id = 'btn-wheel';
    wheel.onclick = () => {
      const r = S.sim.player;
      if (!r || !r.punctured || r.stopFor > 0) return;
      r.punctured = false; r.stopFor = 82; r.stopReason = 'Changing a wheel';
      r.wear = Math.max(0, r.wear - 0.28);
      S.sim.say('CO-DRIVER', 'Out of the car — jack it up, we go as fast as we can.', 'warn');
      AUDIO.sfx.alert();
    };
    const insp = el('button', '', 'CHECK<br>THE CAR'); insp.id = 'btn-insp';
    insp.onclick = () => {
      const r = S.sim.player;
      if (!r || r.stopFor > 0 || r.finished) return;
      r.stopFor = 14; r.stopReason = 'Crew checking the car';
      r.dmg.cool = clamp(r.dmg.cool + 18, 0, 100);
      r.dmg.body = clamp(r.dmg.body + 8, 0, 100);
      r.temp = Math.max(S.sim.ambient + 45, r.temp - 34);
      r.confidence = clamp(r.confidence + 0.10, 0, 1.15);
      S.sim.say('ENGINEER', 'Quick look over the car — that has cost us time but we know what we have got.', '');
      AUDIO.sfx.click();
    };
    tb.append(cut, wheel, insp);

    const sb = $('#speed-btns'); sb.innerHTML = '';
    [['❚❚', 0], ['1×', 1], ['4×', 4], ['8×', 8], ['20×', 20]].forEach(([lbl, v]) => {
      const b = el('button', S.rate === v ? 'on' : '', lbl);
      b.onclick = () => { S.rate = v; AUDIO.sfx.click(); refreshSpeedBtns(); };
      b.dataset.v = v;
      sb.appendChild(b);
    });
    const f = el('button', S.follow ? 'on' : '', 'FOLLOW');
    f.id = 'btn-follow';
    f.onclick = () => { S.follow = !S.follow; f.classList.toggle('on', S.follow); AUDIO.sfx.click(); };
    sb.appendChild(f);
    const snd = el('button', S.sound ? 'on' : '', S.sound ? '♪ ON' : '♪ OFF');
    snd.id = 'btn-snd-live';
    snd.onclick = () => {
      S.sound = !S.sound;
      AUDIO.enable(S.sound);
      if (S.sound) AUDIO.setCar(S.event.player.machine);
      snd.textContent = S.sound ? '♪ ON' : '♪ OFF';
      snd.classList.toggle('on', S.sound);
      const t = $('#btn-sound'); if (t) t.textContent = 'SOUND: ' + (S.sound ? 'ON' : 'OFF');
    };
    sb.appendChild(snd);
    refreshSpeedBtns();
    setPace(2, true);
    $('#btn-view-onboard').onclick = () => { setView('onboard'); AUDIO.sfx.click(); };
    $('#btn-view-map').onclick = () => { setView('map'); AUDIO.sfx.click(); };
  }

  function refreshSpeedBtns() {
    $$('#speed-btns button[data-v]').forEach(b => b.classList.toggle('on', +b.dataset.v === S.rate));
  }

  function setPace(id, silent) {
    const r = S.sim && S.sim.player;
    if (!r || r.finished || r.retired) return;
    r.pace = id;
    $$('#pace-btns button').forEach(b => {
      const on = +b.dataset.p === id;
      b.classList.toggle('on', on);
      b.style.background = on ? DATA.PACE[id].col : '';
      b.style.borderColor = on ? DATA.PACE[id].col : '';
    });
    if (!silent) { S.sim.say('DRIVER', DATA.PACE[id].radio, id >= 3 ? 'warn' : ''); AUDIO.sfx.radio(); }
  }

  function renderLiveStatic() {
    const ev = S.event, st = S.sim.stage, w = ev.weather;
    $('#stage-top').innerHTML = `
      <div class="stg-name">SS${st.index + 1} · ${st.name}<small>${ev.rally.name} · ${st.km.toFixed(2)} km · ${st.surf}${st.power ? ' · power stage' : ''}</small></div>
      <div class="stg-chips">
        <div class="chip"><div class="cl">Conditions</div><div class="cv" id="hud-weather">${w.icon} ${w.label}</div></div>
        <div class="chip"><div class="cl">Grip</div><div class="cv" id="hud-grip">—</div></div>
        <div class="chip"><div class="cl">Start time</div><div class="cv">${w.time}</div></div>
        <div class="chip"><div class="cl">Stage clock</div><div class="cv" id="hud-clock">0:00.0</div></div>
      </div>`;
    $('#map-badge').textContent = 'LIVE TRACKER · ALL CREWS ALIGNED FROM THEIR OWN START';
    $('#radio').innerHTML = '';
    $('#wire').innerHTML = '';
    S._radioSeen = 0; S._wireSeen = 0; S._splitSeen = 0; S._finPop = false;
    S._lastSeg = undefined; S._momSeen = 0; S._noteSaid = undefined;
    $('#split-pop').classList.remove('show');
  }

  /* broadcast-style split banner */
  function popSplit(label, value, sub, kind) {
    const p = $('#split-pop');
    p.className = 'split-pop show ' + (kind || '');
    p.innerHTML = `<div class="sp-lbl">${label}</div><div class="sp-val">${value}</div><div class="sp-sub">${sub}</div>`;
    clearTimeout(S._popT);
    S._popT = setTimeout(() => p.classList.remove('show'), 4200);
    AUDIO.sfx.split();
  }

  /* ---------------- the loop ---------------- */
  function loop(now) {
    S.raf = requestAnimationFrame(loop);
    const real = Math.min(0.12, (now - S.last) / 1000);
    S.last = now;

    if (S.countdown > 0) {
      S.countdown -= real;
      const n = Math.ceil(S.countdown - 0.2);
      const cd = $('#countdown');
      const phase = S.countdown > 0.2 ? n : 0;
      if (S._cdLast !== phase) {
        const lit = Math.max(0, Math.min(3, 4 - n));
        const lamps = i => `<i class="${phase === 0 ? 'green' : (i < lit ? 'red' : '')}"></i>`;
        cd.innerHTML = phase > 0
          ? `<div><div class="gantry">${[0, 1, 2].map(lamps).join('')}</div>
               <div class="cd-num">${Math.max(1, n)}</div>
               <div class="cd-txt">${S.sim.stage.name.toUpperCase()} · ${S.sim.stage.km.toFixed(2)} KM · CAR ${S.event.player.num}</div></div>`
          : `<div><div class="gantry">${[0, 1, 2].map(lamps).join('')}</div><div class="cd-num" style="color:#5fe0a0">GO</div></div>`;
        S._cdLast = phase;
        AUDIO.sfx.beep();
      }
      if (S.countdown <= 0) { cd.classList.remove('on'); AUDIO.sfx.go(); }
      return;
    }

    const sim = S.sim;
    if (!sim.done && S.rate > 0) {
      S.acc += real * S.rate;
      let steps = 0, max = S.rate >= 20 ? 900 : 400;
      while (S.acc >= SIM.DT && steps < max && !sim.done) { sim.step(); S.acc -= SIM.DT; steps++; }
      if (S.acc > 2) S.acc = 0;
    }

    if (S.view === 'onboard') { ONBOARD.draw(sim, sim.player, real); drawMini(); }
    else drawMap();
    S.uiAcc += real;
    if (S.uiAcc > 0.12) { S.uiAcc = 0; drawHUD(); }

    if (sim.done && !S._finished) {
      S._finished = true;
      setTimeout(() => { cancelAnimationFrame(S.raf); showResult(); }, 700);
    }
  }

  function drawMini() {
    const sim = S.sim, st = sim.stage, mm = S.mini, r = sim.player;
    if (!mm || !r) return;
    const f = clamp(r.dist / st.length, 0, 1);
    mm.done.style.strokeDashoffset = mm.len * (1 - f);
    const p = STAGE.pointAt(st, r.dist);
    mm.me.setAttribute('cx', p.x.toFixed(1));
    mm.me.setAttribute('cy', p.y.toFixed(1));
  }

  function drawMap() {
    const sim = S.sim, st = sim.stage, m = S.map;
    if (!m) return;
    sim.runners.forEach((r, i) => {
      const g = m.cars[i];
      if (r.retired) { g.style.opacity = .25; }
      const p = STAGE.pointAt(st, r.dist);
      g.setAttribute('transform', `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
    });
    const pl = sim.player;
    if (pl) {
      const f = clamp(pl.dist / st.length, 0, 1);
      m.travelled.style.strokeDashoffset = m.len * (1 - f);
      // camera
      const p = STAGE.pointAt(st, pl.dist);
      let want;
      if (S.follow && !pl.finished) {
        const zw = 300, zh = 186;
        want = [clamp(p.x - zw / 2, -40, 1040 - zw), clamp(p.y - zh / 2, -40, 660 - zh), zw, zh];
      } else want = [0, 0, 1000, 620];
      if (!S.viewCur) S.viewCur = want.slice();
      const k = 0.12;
      for (let i = 0; i < 4; i++) S.viewCur[i] += (want[i] - S.viewCur[i]) * k;
      m.svg.setAttribute('viewBox', S.viewCur.map(v => v.toFixed(1)).join(' '));
    }
  }

  function drawHUD() {
    const sim = S.sim, st = sim.stage, r = sim.player;
    /* timing */
    const board = sim.board();
    const tnode = $('#timing');
    const html = board.map(b => {
      const cr = b.r;
      const cls = 'tm-row' + (cr.isPlayer ? ' me' : '') + (b.pos === 1 && !b.out ? ' lead' : '') + (b.out ? ' out' : '');
      const gcls = b.display === 'FASTEST' ? 'fastest' : (b.display[0] === '+' ? 'pos' : '');
      return `<div class="${cls}"><div class="p">${b.out ? '—' : b.pos}</div>
        <div class="n"><span class="livery-dot" style="background:${cr.machine.col};box-shadow:inset -3px 0 0 ${cr.machine.col2}"></span>${cr.crew.driver.split(' ').pop()} <i>${cr.entry.num}</i>${cr.stopFor > 0 ? ' <i style="color:#ff8a5c">' + (cr.stopReason || 'STOPPED') + '</i>' : ''}</div>
        <div class="g ${gcls}">${b.display}</div>
        <div class="prog"><i style="width:${(b.progress * 100).toFixed(1)}%"></i></div></div>`;
    }).join('');
    tnode.innerHTML = html;

    /* wire */
    if (sim.feed.length > S._wireSeen) {
      const w = $('#wire');
      for (let i = S._wireSeen; i < sim.feed.length; i++) {
        const f = sim.feed[i];
        w.insertBefore(el('div', f.kind, f.txt), w.firstChild);
      }
      S._wireSeen = sim.feed.length;
      while (w.children.length > 40) w.removeChild(w.lastChild);
    }

    /* radio */
    if (sim.radio.length > S._radioSeen) {
      const rn = $('#radio');
      for (let i = S._radioSeen; i < sim.radio.length; i++) {
        const msg = sim.radio[i];
        rn.insertBefore(el('div', 'msg ' + msg.kind, `<span class="who">${msg.who} · ${fmt(msg.t)}</span>${msg.txt}`), rn.firstChild);
      }
      S._radioSeen = sim.radio.length;
      if (sim.radio.length) AUDIO.sfx.radio();
      while (rn.children.length > 30) rn.removeChild(rn.lastChild);
    }

    $('#hud-grip').textContent = (sim.grip * 100).toFixed(0) + '%';
    $('#hud-weather').textContent = sim.rain > 0.5 ? '🌧 wet road' : sim.visibility < 0.6 ? '🌁 poor visibility' : S.event.weather.icon + ' ' + S.event.weather.label;
    if (r) $('#hud-clock').textContent = fmt(r.time);

    if (!r) return;

    /* split banners */
    if (r.splitTimes.length > (S._splitSeen || 0)) {
      const i = r.splitTimes.length - 1;
      const g = sim.gapAtSplit(r, i);
      popSplit('SPLIT ' + (i + 1) + ' · ' + ((st.splits[i] / 1000).toFixed(1)) + ' KM',
        g <= 0.049 ? 'FASTEST' : '+' + g.toFixed(1),
        fmt(r.splitTimes[i]) + ' ELAPSED', g <= 0.049 ? 'good' : g > 3 ? 'bad' : '');
      S._splitSeen = r.splitTimes.length;
    }
    if (r.finished && !S._finPop) {
      S._finPop = true;
      const b = sim.board().find(x => x.r === r);
      popSplit('STAGE FINISH', fmt(r.stageTime), 'PROVISIONAL ' + ordinal(b ? b.pos : 1), (b && b.pos === 1) ? 'good' : '');
    }

    /* telemetry */
    const kph = r.speed * 3.6;
    const seg = st.segs[Math.max(0, r.segIdx)];
    const tgt = r.finished || r.retired ? 0 : sim.targetSpeed(r, seg) * 3.6;

    /* how sideways is it: tight corners on a loose surface throw stones */
    const slip = clamp(
      (seg.kind === 'corner' ? (7 - seg.sev) / 6 : 0.04)
      * (st.surf === 'tarmac' ? 0.4 : st.surf === 'snow' ? 1.15 : 1)
      * (r.cutting ? 1.25 : 1) * (0.6 + DATA.PACE[r.pace].risk * 0.25), 0, 1);

    const stopped = r.stopFor > 0 || r.finished || r.retired;
    const eng = AUDIO.update(kph, tgt, st.surf, stopped, slip, S.rate,
                             stopped ? 0.04 : r.throttle);

    /* physical events the car goes over or into */
    if (S._lastSeg === undefined) S._lastSeg = r.segIdx;
    if (r.segIdx > S._lastSeg) {
      for (let i = S._lastSeg + 1; i <= r.segIdx && i < st.segs.length; i++) {
        const h = st.segs[i].haz;
        if (h === 'jump' || h === 'crest') AUDIO.event('land', kph > 110 ? 1 : 0.55);
        else if (h === 'bumpy' || h === 'ruts' || h === 'rocks' || h === 'dip') AUDIO.event('bump', 0.8);
      }
      S._lastSeg = r.segIdx;
    }
    if (r.moments.length > (S._momSeen || 0)) { AUDIO.event('hit', 1); S._momSeen = r.moments.length; }

    /* the co-driver reads the road ahead */
    if (sim.notes.length > (S._noteSaid || 0)) {
      const n = sim.notes[sim.notes.length - 1];
      if (S._noteSaid !== undefined) AUDIO.say(n.txt);
      S._noteSaid = sim.notes.length;
    }
    const rpm = eng.rpm || clamp((kph % 40) / 40 * 0.7 + 0.25, 0, 1);
    const gear = eng.gear || Math.min(6, Math.max(1, Math.round(kph / 32)));
    $('#telemetry').innerHTML = `
      <div class="spd"><b>${Math.round(kph)}</b><span>KM/H</span></div>
      <div class="gear">${r.stopFor > 0 ? 'N' : gear}</div>
      <div>
        <div class="rpmbar"><i style="width:${(rpm * 100).toFixed(0)}%"></i></div>
        <div class="rpmlabels"><span>IDLE</span><span>RPM</span><span>LIMITER</span></div>
      </div>
      <div class="tele-k"><div class="cl">Distance</div><div class="cv">${(r.dist / 1000).toFixed(2)} / ${st.km.toFixed(2)}</div></div>
      <div class="tele-k"><div class="cl">Water temp</div><div class="cv" style="color:${r.temp > 118 ? '#ff4d4d' : r.temp > 110 ? '#ffc857' : '#e6eef6'}">${r.temp.toFixed(0)}°C</div></div>`;

    /* car panel */
    const wear = clamp(r.wear, 0, 1.2);
    const wcol = wear > 0.85 ? '#ff4d4d' : wear > 0.6 ? '#ffc857' : '#5fe0a0';
    const wheelHtml = ['FL', 'FR', 'RL', 'RR'].map((lbl, i) => {
      const flat = r.punctured && i === 2;
      const w = flat ? 1 : clamp(wear + (i < 2 ? 0.04 : -0.02), 0, 1);
      return `<div class="wheel${flat ? ' flat' : ''}"><div class="w"><i style="height:${(1 - w) * 100}%;background:${flat ? '#5a1f1f' : wcol}"></i></div>
        <div class="lbl">${flat ? 'FLAT' : lbl + ' ' + Math.round((1 - w) * 100) + '%'}</div></div>`;
    }).join('');
    $('#car-state').innerHTML = `
      <div class="kv"><span class="k">${r.machine.cls}</span><span class="v" style="font-size:12px">${r.machine.name}</span></div>
      ${carSvg(r.machine, 96, r.dmg)}
      <div class="kv"><span class="k">Tyre</span><span class="v">${DATA.TYRES[r.tyre].name}</span></div>
      <div class="tyre-vis">${wheelHtml}</div>
      <div class="cond-grid" style="margin-top:12px">${SIM.COMPONENTS.map(c => {
        const hp = r.dmg[c.id], col = hp > 75 ? '#5fe0a0' : hp > 45 ? '#ffc857' : '#ff4d4d';
        return `<div class="cond"><div class="cn">${c.name}</div><div class="hp"><i style="width:${hp}%;background:${col}"></i></div><div class="cv" style="color:${col}">${Math.round(hp)}</div></div>`;
      }).join('')}</div>`;

    const confCol = r.confidence > 1 ? '#5fe0a0' : r.confidence > 0.8 ? '#ffc857' : '#ff4d4d';
    $('#crew-state').innerHTML = `
      <div class="cond"><div class="cn">Confidence</div><div class="hp"><i style="width:${clamp((r.confidence - 0.5) / 0.65, 0, 1) * 100}%;background:${confCol}"></i></div><div class="cv">${Math.round(r.confidence * 100)}</div></div>
      <div class="cond"><div class="cn">Stamina</div><div class="hp"><i style="width:${r.stamina * 100}%;background:#5fb0ff"></i></div><div class="cv">${Math.round(r.stamina * 100)}</div></div>
      <div class="kv"><span class="k">Pace</span><span class="v" style="color:${DATA.PACE[r.pace].col}">${DATA.PACE[r.pace].name}</span></div>
      <div class="kv"><span class="k">Road position</span><span class="v">${r.roadPos}</span></div>`;

    $('#btn-wheel').disabled = !r.punctured || r.stopFor > 0;
    $('#btn-wheel').classList.toggle('urgent', r.punctured && r.stopFor <= 0);
    $('#btn-insp').disabled = r.stopFor > 0 || r.finished || r.retired;

    /* pace notes ladder */
    const notes = sim.notes;
    const shown = notes.slice(-4).reverse();
    $('#ladder').innerHTML = shown.map((n, i) =>
      `<div class="note n${i}${n.haz ? ' haz' : ''}"><span class="nd">${(n.d / 1000).toFixed(2)} KM</span>${n.txt}</div>`
    ).reverse().join('');
  }

  /* ================================================================
     STAGE RESULT
     ================================================================ */
  function showResult() {
    cancelAnimationFrame(S.raf);
    S.raf = 0;
    const sim = S.sim, ev = S.event, st = sim.stage;
    const me = sim.player;
    const res = ev.commitStage(sim);
    const fin = res.fin;
    const myPos = fin.findIndex(r => r.isPlayer) + 1;
    const winner = fin[0];

    $('#res-head').innerHTML = `
      <div>
        <div class="pre-title">SS${st.index + 1} · ${st.name}</div>
        <div class="pre-sub">${st.km.toFixed(2)} km · ${sim.rain > 0.4 ? 'wet' : 'dry'} · won by ${winner ? winner.crew.driver : '—'}</div>
      </div>
      <div style="text-align:right">
        <div class="res-pos">${me.finished ? ordinal(myPos) : 'DNF'}<small>${me.finished ? ' on the stage' : ''}</small></div>
        <div class="pre-sub">${me.finished ? fmt(me.stageTime) + (myPos > 1 ? ' · +' + (me.stageTime - winner.stageTime).toFixed(1) : ' · STAGE WIN') : me.retireReason}</div>
      </div>`;

    const rt = $('#res-times'); rt.innerHTML = '';
    fin.forEach((r, i) => {
      const row = el('div', 'st-row' + (r.isPlayer ? ' me' : '') + (i === 0 ? ' p1' : ''));
      row.innerHTML = `<div class="p">${i + 1}</div>
        <div class="n">${r.crew.driver}<small>${DATA.TYRES[r.tyre].short} · ${DATA.PACE[r.pace].short}</small></div>
        <div class="t">${fmt(r.stageTime)}</div>
        <div class="g">${i === 0 ? '' : '+' + (r.stageTime - fin[0].stageTime).toFixed(1)}</div>`;
      rt.appendChild(row);
    });
    res.out.forEach(r => {
      const row = el('div', 'st-row out' + (r.isPlayer ? ' me' : ''));
      row.innerHTML = `<div class="p">—</div><div class="n">${r.crew.driver}<small>${r.retireReason || 'did not finish'}</small></div>
        <div class="t">DNF</div><div class="g"></div>`;
      rt.appendChild(row);
    });

    const avg = me.finished ? (st.km / (me.stageTime / 3600)) : 0;
    $('#res-mine').innerHTML = `
      <div class="kv"><span class="k">Stage time</span><span class="v">${me.finished ? fmt(me.stageTime) : '—'}</span></div>
      <div class="kv"><span class="k">Average speed</span><span class="v">${avg ? avg.toFixed(1) + ' km/h' : '—'}</span></div>
      <div class="kv"><span class="k">Top speed</span><span class="v">${(me.topSpeed * 3.6).toFixed(0)} km/h</span></div>
      <div class="kv"><span class="k">Tyres left</span><span class="v">${Math.max(0, Math.round((1 - me.wear) * 100))}%</span></div>
      <div class="kv"><span class="k">Splits</span><span class="v">${me.splitTimes.map(t => fmt(t)).join('  ·  ') || '—'}</span></div>
      <div class="kv"><span class="k">Overall</span><span class="v">${ordinal(ev.standingsPos(ev.player))}</span></div>`;

    drawTrace(me, st);

    const mm = $('#res-moments'); mm.innerHTML = '';
    if (!me.moments.length) mm.innerHTML = '<div style="border-left-color:#5fe0a0"><span>Clean run — not a single moment reported.</span></div>';
    me.moments.forEach(m => mm.appendChild(el('div', '', `<span>${(m.d / 1000).toFixed(2)} km</span><span>${m.txt}</span><span>${m.loss ? '-' + m.loss.toFixed(1) + 's' : ''}</span>`)));

    $('#btn-res-done').onclick = () => { AUDIO.sfx.click(); S._finished = false; ev.finished ? showFinal() : showHub(); };
    AUDIO.enable(false);
    go('result');
  }

  function drawTrace(r, st) {
    const svg = $('#trace');
    if (!r.trace.length) { svg.innerHTML = ''; return; }
    const W = 620, H = 150, maxV = Math.max(...r.trace.map(t => t.v), 60);
    let d = '';
    r.trace.forEach((t, i) => {
      const x = t.d / st.length * W, y = H - (t.v / maxV) * (H - 14) - 6;
      d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    });
    const marks = r.moments.map(m => {
      const x = m.d / st.length * W;
      return `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#ff6b2c" stroke-width="1" stroke-dasharray="3 3" opacity=".7"/>`;
    }).join('');
    const splits = st.splits.map(s => {
      const x = s / st.length * W;
      return `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#5fb0ff" stroke-width="1" opacity=".45"/>`;
    }).join('');
    svg.innerHTML = `${splits}${marks}
      <path d="${d}" fill="none" stroke="#d7ff3e" stroke-width="1.6"/>
      <text x="6" y="14" fill="#54677a" font-size="10" font-family="monospace">${Math.round(maxV)} KM/H</text>
      <text x="${W - 6}" y="${H - 5}" fill="#54677a" font-size="10" font-family="monospace" text-anchor="end">FINISH</text>`;
  }

  /* ================================================================
     FINAL
     ================================================================ */
  function showFinal() {
    const ev = S.event, st = ev.standings();
    const pts = ev.points();
    const me = st.find(x => x.e.isPlayer);
    const win = st[0];
    const podium = me.pos <= 3;
    $('#final-head').innerHTML = `
      <div class="res-head">
        <div>
          <div class="hub-title">${ev.rally.flag} ${ev.rally.name}</div>
          <div class="hub-meta">Final classification · ${ev.stages.length} stages · ${ev.stages.reduce((a, s) => a + s.km, 0).toFixed(1)} km</div>
        </div>
        <div style="text-align:right">
          <div class="trophy">${me.pos === 1 ? '🏆' : podium ? '🥈' : me.e.out ? '🚧' : '🏁'}</div>
          <div class="res-pos">${me.e.out ? 'OUT' : ordinal(me.pos)}</div>
        </div>
      </div>`;
    renderStandings($('#final-table'), ev, pts);

    const mf = ev.manufacturers();
    $('#final-table').insertAdjacentHTML('beforeend', `
      <div class="panel-title mt">Manufacturers' points</div>
      ${mf.filter(m => m[0] !== 'Privateer').map(m =>
        `<div class="st-row"><div class="p"></div><div class="n">${m[0]}</div>
         <div class="t"></div><div class="g" style="color:var(--acc)">${m[1]}</div></div>`).join('')}`);

    const wins = ev.player.bestStages;
    const lines = [];
    lines.push(`<b>${win.e.crew.driver}</b> wins ${ev.rally.name} for ${win.e.crew.team}, ${st[1] ? 'by <span class="hl">' + (st[1].total - win.total).toFixed(1) + 's</span> from ' + st[1].e.crew.driver : 'unopposed'}.`);
    if (me.pos === 1) lines.push('You <span class="hl">won the rally</span>. Six stages, a service park full of decisions, and it was your name at the top of the board.');
    else if (podium) lines.push(`A podium. <b>${ordinal(me.pos)} overall</b>, ${(me.gap).toFixed(1)}s off the win.`);
    else if (me.e.out) lines.push('Your rally ended in the ditch, and three restarts is where the organisers draw the line.');
    else lines.push(`<b>${ordinal(me.pos)} overall</b>, ${(me.gap).toFixed(1)}s behind. There are tenths in that road book you did not take.`);
    lines.push(`Stage wins: <span class="hl">${wins}</span> of ${ev.stages.length}.`);
    const pw = ev.stages[ev.stages.length - 1];
    const pwBest = bestOfStage(ev, ev.stages.length - 1);
    if (pwBest) lines.push(`Fastest on the closing Power Stage: <b>${pwBest.crew.driver}</b> in ${fmt(pwBest.t)}.`);
    const dnfs = ev.entries.filter(e => e.restarted > 0).length;
    lines.push(`${dnfs} crew${dnfs === 1 ? '' : 's'} needed a Super Rally restart across the weekend.`);
    lines.push(...ev.wire.slice(-6).map(w => w.txt + '.'));
    $('#final-report').innerHTML = lines.map(l => '<p style="margin:0 0 12px">' + l + '</p>').join('');

    $('#btn-final-again').onclick = () => { AUDIO.sfx.click(); renderRallies(); go('rally'); };
    go('final');
  }

  function ordinal(n) {
    if (!isFinite(n)) return '—';
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  /* ================================================================
     KEYBOARD
     ================================================================ */
  function keys(e) {
    if (!$('#screen-live').classList.contains('active')) return;
    if (e.key >= '1' && e.key <= '5') { setPace(+e.key - 1); e.preventDefault(); }
    else if (e.key === ' ') { S.rate = S.rate === 0 ? 8 : 0; refreshSpeedBtns(); e.preventDefault(); }
    else if (e.key.toLowerCase() === 'c') $('#btn-cut').click();
    else if (e.key.toLowerCase() === 'f') $('#btn-follow').click();
    else if (e.key.toLowerCase() === 'v') setView(S.view === 'onboard' ? 'map' : 'onboard');
    else if (e.key === ']') { const o = [0, 1, 4, 8, 20]; S.rate = o[Math.min(o.length - 1, o.indexOf(S.rate) + 1)]; refreshSpeedBtns(); }
    else if (e.key === '[') { const o = [0, 1, 4, 8, 20]; S.rate = o[Math.max(0, o.indexOf(S.rate) - 1)]; refreshSpeedBtns(); }
  }

  /* ---------------- boot ---------------- */
  function boot() {
    initTitle();
    document.addEventListener('keydown', keys);
    window.addEventListener('resize', () => { if (S.view === 'onboard') ONBOARD.resize(); });
  }

  return { boot, go, S, showResult, showHub, showFinal, setView };
})();

document.addEventListener('DOMContentLoaded', APP.boot);
