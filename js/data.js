/* ============================================================
   APEX RALLY — Stage Command
   data.js : crews, machinery, tyres, rallies & stage blueprints
   ============================================================ */

const DATA = (() => {

  /* ---------- tyre compounds ---------- */
  const TYRES = {
    gsoft:  { id:'gsoft',  name:'Gravel Soft',    short:'GS', surf:'gravel', grip:1.045, wear:1.55, wet:0.94, cold:1.00, icon:'▲' },
    gmed:   { id:'gmed',   name:'Gravel Medium',  short:'GM', surf:'gravel', grip:1.000, wear:1.00, wet:0.97, cold:1.00, icon:'■' },
    ghard:  { id:'ghard',  name:'Gravel Hard',    short:'GH', surf:'gravel', grip:0.965, wear:0.68, wet:0.99, cold:1.00, icon:'●' },
    tsoft:  { id:'tsoft',  name:'Tarmac Soft',    short:'TS', surf:'tarmac', grip:1.055, wear:1.60, wet:0.86, cold:0.97, icon:'▲' },
    thard:  { id:'thard',  name:'Tarmac Hard',    short:'TH', surf:'tarmac', grip:1.000, wear:0.80, wet:0.90, cold:0.99, icon:'●' },
    twet:   { id:'twet',   name:'Tarmac Wet',     short:'TW', surf:'tarmac', grip:0.905, wear:0.95, wet:1.14, cold:1.02, icon:'◆' },
    snow:   { id:'snow',   name:'Studded Snow',   short:'SN', surf:'snow',   grip:1.000, wear:0.90, wet:1.02, cold:1.03, icon:'✻' },
    xtreme: { id:'xtreme', name:'Reinforced',     short:'RF', surf:'gravel', grip:0.930, wear:0.42, wet:0.99, cold:1.00, icon:'◍', tough:0.55 }
  };

  /* ---------- machinery ----------
     Two eras of the World Rally Championship. Group B cars have monstrous
     power and almost no safety margin; Rally1 cars are hybrid-assisted,
     far better balanced and much harder to break.
     sound: { cyl, redline, turbo, whine, pop } drives the synthesised engine.
  */
  const CARS = {
    /* ---- Rally1, current WRC ---- */
    yaris:  { name:'Toyota GR Yaris Rally1', cls:'Rally1', power:95, handling:96, durability:90, risk:1.00,
              gravel:1.01, tarmac:1.00, snow:1.02, hybrid:true, col:'#e01a2b', col2:'#ffffff',
              sound:{ cyl:4, redline:7500, turbo:0.85, whine:0.55, pop:0.85 } },
    i20:    { name:'Hyundai i20 N Rally1',   cls:'Rally1', power:96, handling:94, durability:87, risk:1.03,
              gravel:1.00, tarmac:1.02, snow:1.00, hybrid:true, col:'#0b3d91', col2:'#8ec6ff',
              sound:{ cyl:4, redline:7600, turbo:0.90, whine:0.60, pop:0.90 } },
    puma:   { name:'Ford Puma Rally1',       cls:'Rally1', power:94, handling:93, durability:92, risk:1.00,
              gravel:1.01, tarmac:0.99, snow:1.01, hybrid:true, col:'#1b4fd8', col2:'#e8241f',
              sound:{ cyl:4, redline:7400, turbo:0.88, whine:0.50, pop:0.88 } },
    fabia:  { name:'Škoda Fabia RS Rally2',  cls:'Rally2', power:83, handling:90, durability:95, risk:0.94,
              gravel:0.99, tarmac:0.99, snow:1.00, col:'#0e7d3f', col2:'#d8f5e2',
              sound:{ cyl:4, redline:7000, turbo:0.70, whine:0.42, pop:0.70 } },
    c3r2:   { name:'Citroën C3 Rally2',      cls:'Rally2', power:82, handling:89, durability:94, risk:0.95,
              gravel:0.98, tarmac:1.00, snow:0.99, col:'#c8102e', col2:'#ffffff',
              sound:{ cyl:4, redline:7000, turbo:0.70, whine:0.40, pop:0.68 } },

    /* ---- Group B, 1986 ---- */
    s1e2:   { name:'Audi Sport quattro S1 E2', cls:'Group B', power:100, handling:82, durability:70, risk:1.42,
              gravel:1.03, tarmac:0.95, snow:1.06, col:'#e6e6e6', col2:'#d5001c',
              sound:{ cyl:5, redline:8000, turbo:1.00, whine:0.80, pop:1.00 } },
    s4:     { name:'Lancia Delta S4',          cls:'Group B', power:99,  handling:87, durability:66, risk:1.38,
              gravel:1.02, tarmac:1.00, snow:1.02, col:'#1a2e6e', col2:'#e2001a',
              sound:{ cyl:4, redline:8200, turbo:0.98, whine:0.72, pop:0.95 } },
    t16:    { name:'Peugeot 205 Turbo 16 E2',  cls:'Group B', power:97,  handling:90, durability:74, risk:1.30,
              gravel:1.03, tarmac:1.00, snow:1.01, col:'#1d1d1b', col2:'#f5c400' ,
              sound:{ cyl:4, redline:8000, turbo:0.95, whine:0.68, pop:0.92 } },
    rs200:  { name:'Ford RS200',               cls:'Group B', power:95,  handling:91, durability:72, risk:1.28,
              gravel:1.02, tarmac:1.01, snow:1.00, col:'#f2f2f2', col2:'#0a53a8',
              sound:{ cyl:4, redline:8000, turbo:0.92, whine:0.66, pop:0.90 } },
    m6r4:   { name:'MG Metro 6R4',             cls:'Group B', power:90,  handling:92, durability:64, risk:1.26,
              gravel:1.02, tarmac:1.00, snow:0.99, col:'#e8e8e8', col2:'#d4111c',
              sound:{ cyl:6, redline:9000, turbo:0.00, whine:0.85, pop:0.35 } },
    bx4tc:  { name:'Citroën BX 4TC',           cls:'Group B', power:88,  handling:78, durability:68, risk:1.34,
              gravel:0.98, tarmac:0.98, snow:1.00, col:'#d9d9d9', col2:'#0a53a8',
              sound:{ cyl:4, redline:7200, turbo:0.85, whine:0.55, pop:0.80 } },
    r5max:  { name:'Renault 5 Maxi Turbo',     cls:'Group B', power:89,  handling:84, durability:73, risk:1.30,
              gravel:0.97, tarmac:1.04, snow:0.96, col:'#f5f5f5', col2:'#f7c600',
              sound:{ cyl:4, redline:7600, turbo:0.94, whine:0.58, pop:0.86 } },
    manta:  { name:'Opel Manta 400',           cls:'Group B', power:82,  handling:86, durability:82, risk:1.15,
              gravel:0.97, tarmac:1.01, snow:0.98, col:'#ffffff', col2:'#1b6fb5',
              sound:{ cyl:4, redline:8000, turbo:0.00, whine:0.60, pop:0.30 } },
    o37:    { name:'Lancia Rally 037',         cls:'Group B', power:86,  handling:89, durability:80, risk:1.20,
              gravel:0.95, tarmac:1.05, snow:0.94, col:'#ffffff', col2:'#e2001a',
              sound:{ cyl:4, redline:8400, turbo:0.20, whine:0.62, pop:0.45 } },
    p959:   { name:'Porsche 959 Rally',        cls:'Group B', power:96,  handling:85, durability:88, risk:1.14,
              gravel:1.01, tarmac:1.00, snow:1.00, col:'#eceff1', col2:'#2b2b2b',
              sound:{ cyl:6, redline:7800, turbo:0.90, whine:0.50, pop:0.70 } }
  };

  /* ---------- eras : who drives what ---------- */
  const ERAS = {
    rally1: {
      id:'rally1', name:'Rally1 Hybrid', years:'2024',
      blurb:'Four-wheel-drive, 1.6 turbo plus a 100 kW hybrid unit, and a safety cell that will survive almost anything. Three manufacturers, two privateer Rally2 crews making up the numbers.',
      entries:[
        { crew:'kallio',    car:'yaris', team:'Toyota Gazoo Racing WRT',  num:1  },
        { crew:'moreau',    car:'yaris', team:'Toyota Gazoo Racing WRT',  num:17 },
        { crew:'takeda',    car:'yaris', team:'Toyota Gazoo Racing WRT',  num:18 },
        { crew:'nyberg',    car:'i20',   team:'Hyundai Shell Mobis WRT',  num:11 },
        { crew:'ferrando',  car:'i20',   team:'Hyundai Shell Mobis WRT',  num:8  },
        { crew:'okonjo',    car:'i20',   team:'Hyundai Shell Mobis WRT',  num:4  },
        { crew:'brennan',   car:'puma',  team:'M-Sport Ford WRT',         num:16 },
        { crew:'novak',     car:'puma',  team:'M-Sport Ford WRT',         num:13 },
        { crew:'lindqvist', car:'puma',  team:'M-Sport Ford WRT',         num:44 },
        { crew:'vasquez',   car:'yaris', team:'Toyota Gazoo Racing NG',   num:69 },
        { crew:'haddad',    car:'fabia', team:'Privateer',                num:21 },
        { crew:'sorrell',   car:'c3r2',  team:'Privateer',                num:32 }
      ]
    },
    groupb: {
      id:'groupb', name:'Group B', years:'1986',
      blurb:'Five hundred horsepower, composite bodywork, no restrictions worth the name. The fastest and most dangerous cars ever to contest a special stage — banned at the end of this season.',
      entries:[
        { crew:'kallio',    car:'s1e2',  team:'Audi Sport',           num:1  },
        { crew:'nyberg',    car:'s1e2',  team:'Audi Sport',           num:2  },
        { crew:'ferrando',  car:'s4',    team:'Lancia Martini',       num:4  },
        { crew:'moreau',    car:'s4',    team:'Lancia Martini',       num:5  },
        { crew:'brennan',   car:'t16',   team:'Peugeot Talbot Sport', num:7  },
        { crew:'takeda',    car:'t16',   team:'Peugeot Talbot Sport', num:8  },
        { crew:'novak',     car:'rs200', team:'Ford Motorsport',      num:14 },
        { crew:'sorrell',   car:'rs200', team:'Ford Motorsport',      num:15 },
        { crew:'lindqvist', car:'m6r4',  team:'Austin Rover',         num:20 },
        { crew:'okonjo',    car:'p959',  team:'Rothmans Porsche',     num:24 },
        { crew:'vasquez',   car:'r5max', team:'Renault Elf',          num:28 },
        { crew:'haddad',    car:'o37',   team:'Jolly Club Lancia',    num:31 }
      ]
    }
  };

  /* ---------- crews ----------
     pace        : raw speed ceiling
     consistency : resistance to mistakes
     tyreCare    : wear management
     mechanical  : mechanical sympathy / damage avoidance
     adaptability: performance in bad weather, night, unknown roads
  */
  const CREWS = [
    { id:'kallio',  driver:'Eero Kallio',     codriver:'M. Rantala',   nat:'FIN', team:'Voltari Works',   car:'velox',
      pace:97, consistency:88, tyreCare:82, mechanical:80, adaptability:90, aggression:0.80,
      bio:'Blindingly fast over crests. Has never once lifted for a jump he could not see over.' },
    { id:'moreau',  driver:'Théo Moreau',     codriver:'L. Arnaud',    nat:'FRA', team:'Voltari Works',   car:'velox',
      pace:94, consistency:95, tyreCare:91, mechanical:92, adaptability:88, aggression:0.55,
      bio:'The metronome. Wins rallies by never once needing to be brilliant.' },
    { id:'nyberg',  driver:'Annika Nyberg',   codriver:'J. Holm',      nat:'SWE', team:'Nordheim Rally',  car:'vargr',
      pace:95, consistency:91, tyreCare:88, mechanical:86, adaptability:96, aggression:0.66,
      bio:'Grew up sideways on ice roads. Rain, fog, night — the worse it gets, the better she looks.' },
    { id:'okonjo',  driver:'Daniel Okonjo',   codriver:'P. Weru',      nat:'KEN', team:'Nordheim Rally',  car:'vargr',
      pace:92, consistency:89, tyreCare:94, mechanical:96, adaptability:87, aggression:0.48,
      bio:'Brings the car home. On rough events that is not a compliment, it is a weapon.' },
    { id:'ferrando',driver:'Marco Ferrando',  codriver:'S. Bellini',   nat:'ITA', team:'Kestrel MSport',  car:'tempest',
      pace:96, consistency:84, tyreCare:79, mechanical:78, adaptability:83, aggression:0.88,
      bio:'Two stage wins and a rolled car, most weekends. Nobody sells tickets like Ferrando.' },
    { id:'takeda',  driver:'Rin Takeda',      codriver:'H. Ogawa',     nat:'JPN', team:'Kestrel MSport',  car:'tempest',
      pace:93, consistency:93, tyreCare:90, mechanical:90, adaptability:91, aggression:0.58,
      bio:'Surgical on tarmac. Reads a damp line better than the weather radar does.' },
    { id:'brennan', driver:'Cara Brennan',    codriver:'D. Quinn',     nat:'IRL', team:'Meridian RT',     car:'corvus',
      pace:94, consistency:87, tyreCare:85, mechanical:83, adaptability:93, aggression:0.74,
      bio:'Forest specialist. Mud, ruts, fog — conditions that ruin everyone else are her office.' },
    { id:'vasquez', driver:'Elías Vásquez',   codriver:'R. Duarte',    nat:'ARG', team:'Meridian RT',     car:'corvus',
      pace:91, consistency:90, tyreCare:92, mechanical:88, adaptability:85, aggression:0.52,
      bio:'Never spectacular, never absent from the podium picture.' },
    { id:'novak',   driver:'Petr Novák',      codriver:'V. Sedlák',    nat:'CZE', team:'Cinder MS',       car:'ember',
      pace:95, consistency:82, tyreCare:76, mechanical:74, adaptability:80, aggression:0.92,
      bio:'Runs the engine hot and the tyres bald. Spectacular while it lasts.' },
    { id:'lindqvist',driver:'Ola Lindqvist',  codriver:'K. Berg',      nat:'NOR', team:'Cinder MS',       car:'ember',
      pace:90, consistency:92, tyreCare:87, mechanical:89, adaptability:89, aggression:0.60,
      bio:'Quiet, tidy, and always still there on Sunday afternoon.' },
    { id:'haddad',  driver:'Yara Haddad',     codriver:'N. Aziz',      nat:'JOR', team:'Ardent WRT',      car:'sabre',
      pace:88, consistency:94, tyreCare:95, mechanical:94, adaptability:86, aggression:0.44,
      bio:'Privateer. Older car, smaller budget, and an uncanny habit of finishing fifth.' },
    { id:'sorrell', driver:'Jack Sorrell',    codriver:'B. Ash',       nat:'GBR', team:'Ardent WRT',      car:'sabre',
      pace:87, consistency:86, tyreCare:84, mechanical:85, adaptability:88, aggression:0.68,
      bio:'Second-year crew, still learning where the limit is by driving straight through it.' }
  ];

  /* ---------- stage blueprint characteristics ----------
     speed      0..1  average velocity of the road
     twist      0..1  density of corners
     rough      0..1  surface damage to the car
     jumps      0..1  crest & jump frequency
     narrow     0..1  trees / ditches / no room for error
  */

  const RALLIES = [
    {
      id:'montecarlo', name:'Rallye Monte-Carlo', country:'Monaco / Alpes-Maritimes', flag:'🇲🇨',
      surface:'tarmac', mixed:true, tyres:['tsoft','thard','twet','snow'],
      blurb:'Dry tarmac, black ice and melting snow — sometimes inside the same corner. Tyre choice wins or loses it here.',
      palette:{ road:'#5b6470', ground:'#141a22', accent:'#9fd8ff' },
      weather:{ base:'cold', rainChance:0.30, snowChance:0.35, fogChance:0.25, tempC:2 },
      stages:[
        { name:'Col de Turini',        km:21.4, speed:0.46, twist:0.92, rough:0.28, jumps:0.10, narrow:0.86, surf:'tarmac', note:'Legendary night climb. Ice in the shadows.' },
        { name:'Sisteron — Thoard',    km:18.9, speed:0.58, twist:0.74, rough:0.34, jumps:0.18, narrow:0.70, surf:'tarmac' },
        { name:'La Bréole',            km:14.2, speed:0.62, twist:0.66, rough:0.30, jumps:0.16, narrow:0.62, surf:'tarmac' },
        { name:'Saint-Léger Ridge',    km:23.8, speed:0.50, twist:0.88, rough:0.36, jumps:0.12, narrow:0.82, surf:'tarmac' },
        { name:'Lantosque',            km:16.7, speed:0.55, twist:0.80, rough:0.32, jumps:0.14, narrow:0.78, surf:'tarmac' },
        { name:'Turini — Power Stage', km:14.9, speed:0.48, twist:0.90, rough:0.30, jumps:0.10, narrow:0.88, surf:'tarmac', power:true }
      ]
    },
    {
      id:'sweden', name:'Rally Sweden', country:'Umeå / Västerbotten', flag:'🇸🇪',
      surface:'snow', tyres:['snow'],
      blurb:'The only true winter round. Studs bite into ice, snow banks lean you through the corners — until they do not.',
      palette:{ road:'#e8f1f8', ground:'#0d1620', accent:'#8fe3ff' },
      weather:{ base:'snow', rainChance:0.05, snowChance:0.55, fogChance:0.15, tempC:-11 },
      stages:[
        { name:'Vännäs',            km:19.6, speed:0.74, twist:0.58, rough:0.22, jumps:0.42, narrow:0.66, surf:'snow' },
        { name:'Sarsjöliden',       km:24.1, speed:0.80, twist:0.48, rough:0.20, jumps:0.56, narrow:0.60, surf:'snow' },
        { name:'Kamsjön',           km:15.3, speed:0.70, twist:0.62, rough:0.26, jumps:0.38, narrow:0.72, surf:'snow' },
        { name:'Botsmark',          km:22.7, speed:0.78, twist:0.52, rough:0.24, jumps:0.50, narrow:0.64, surf:'snow' },
        { name:'Rusksele',          km:18.4, speed:0.76, twist:0.55, rough:0.22, jumps:0.46, narrow:0.68, surf:'snow' },
        { name:'Umeå — Power Stage',km:12.8, speed:0.72, twist:0.60, rough:0.20, jumps:0.40, narrow:0.62, surf:'snow', power:true }
      ]
    },
    {
      id:'finland', name:'Rally Finland', country:'Jyväskylä', flag:'🇫🇮',
      surface:'gravel', tyres:['gsoft','gmed','ghard'],
      blurb:'The Grand Prix of rallying. Sixth-gear crests, blind yumps and no margin whatsoever.',
      palette:{ road:'#9c8462', ground:'#101a12', accent:'#c9ff6b' },
      weather:{ base:'dry', rainChance:0.22, snowChance:0, fogChance:0.10, tempC:19 },
      stages:[
        { name:'Ouninpohja',       km:33.0, speed:0.94, twist:0.42, rough:0.44, jumps:0.95, narrow:0.72, surf:'gravel', note:'The most famous road in rallying. Nine kilometres of it are flat out.' },
        { name:'Päijälä',          km:22.5, speed:0.86, twist:0.50, rough:0.40, jumps:0.80, narrow:0.68, surf:'gravel' },
        { name:'Ruuhimäki',        km:11.2, speed:0.84, twist:0.54, rough:0.38, jumps:0.72, narrow:0.70, surf:'gravel' },
        { name:'Harju Sprint',     km:8.4,  speed:0.72, twist:0.66, rough:0.30, jumps:0.35, narrow:0.58, surf:'gravel' },
        { name:'Lankamaa',         km:24.8, speed:0.88, twist:0.46, rough:0.46, jumps:0.85, narrow:0.74, surf:'gravel' },
        { name:'Laukaa — Power Stage', km:15.6, speed:0.90, twist:0.44, rough:0.42, jumps:0.88, narrow:0.72, surf:'gravel', power:true }
      ]
    },
    {
      id:'sardinia', name:'Rally Italia Sardegna', country:'Alghero / Sardinia', flag:'🇮🇹',
      surface:'gravel', tyres:['gsoft','gmed','ghard','xtreme'],
      blurb:'Narrow, rocky, abrasive and thirty degrees in the shade. Cars come back missing pieces.',
      palette:{ road:'#b08a55', ground:'#1a1508', accent:'#ffb347' },
      weather:{ base:'hot', rainChance:0.10, snowChance:0, fogChance:0.05, tempC:33 },
      stages:[
        { name:'Monte Lerno',      km:26.4, speed:0.64, twist:0.72, rough:0.88, jumps:0.44, narrow:0.84, surf:'gravel', note:'Micky\'s Jump lives here. So do the rocks that end rallies.' },
        { name:'Tergu — Osilo',    km:14.1, speed:0.60, twist:0.78, rough:0.80, jumps:0.30, narrow:0.86, surf:'gravel' },
        { name:'Coiluna',          km:20.8, speed:0.66, twist:0.70, rough:0.84, jumps:0.36, narrow:0.80, surf:'gravel' },
        { name:'Loelle',           km:17.5, speed:0.62, twist:0.74, rough:0.90, jumps:0.34, narrow:0.82, surf:'gravel' },
        { name:'Sa Conchedda',     km:12.9, speed:0.68, twist:0.68, rough:0.78, jumps:0.32, narrow:0.76, surf:'gravel' },
        { name:'Sassari — Power Stage', km:13.6, speed:0.65, twist:0.72, rough:0.82, jumps:0.34, narrow:0.80, surf:'gravel', power:true }
      ]
    },
    {
      id:'safari', name:'Safari Rally Kenya', country:'Naivasha / Rift Valley', flag:'🇰🇪',
      surface:'gravel', tyres:['gmed','ghard','xtreme'],
      blurb:'Not a rally so much as an endurance event with a stopwatch. Fesh-fesh, boulders, and rain that turns roads into rivers.',
      palette:{ road:'#c19a5b', ground:'#1d1608', accent:'#ffd166' },
      weather:{ base:'hot', rainChance:0.42, snowChance:0, fogChance:0.08, tempC:29 },
      stages:[
        { name:'Kedong',           km:31.2, speed:0.76, twist:0.44, rough:0.94, jumps:0.40, narrow:0.42, surf:'gravel', note:'Fesh-fesh dust hides the rocks. Everyone finds one eventually.' },
        { name:'Soysambu',         km:28.7, speed:0.80, twist:0.38, rough:0.88, jumps:0.44, narrow:0.36, surf:'gravel' },
        { name:'Elmenteita',       km:22.4, speed:0.72, twist:0.50, rough:0.92, jumps:0.36, narrow:0.44, surf:'gravel' },
        { name:'Sleeping Warrior', km:19.8, speed:0.68, twist:0.56, rough:0.96, jumps:0.32, narrow:0.50, surf:'gravel' },
        { name:'Hell\'s Gate',     km:24.6, speed:0.74, twist:0.48, rough:0.90, jumps:0.38, narrow:0.46, surf:'gravel' },
        { name:'Oserian — Power Stage', km:16.4, speed:0.78, twist:0.42, rough:0.86, jumps:0.40, narrow:0.40, surf:'gravel', power:true }
      ]
    },
    {
      id:'wales', name:'Rally GB — Dyfnant', country:'Powys / Wales', flag:'🏴󠁧󠁢󠁷󠁬󠁳󠁿',
      surface:'gravel', tyres:['gsoft','gmed','ghard'],
      blurb:'Forest stages in November. Slick clay, standing water, fog in the valleys and a wall of trees either side.',
      palette:{ road:'#6e6a4b', ground:'#0b1410', accent:'#7fe0a0' },
      weather:{ base:'wet', rainChance:0.68, snowChance:0.05, fogChance:0.45, tempC:7 },
      stages:[
        { name:'Myherin',          km:23.9, speed:0.72, twist:0.62, rough:0.56, jumps:0.48, narrow:0.88, surf:'gravel' },
        { name:'Sweet Lamb',       km:11.6, speed:0.66, twist:0.70, rough:0.62, jumps:0.52, narrow:0.80, surf:'gravel' },
        { name:'Hafren',           km:29.3, speed:0.76, twist:0.56, rough:0.60, jumps:0.50, narrow:0.90, surf:'gravel' },
        { name:'Dyfnant',          km:18.2, speed:0.70, twist:0.64, rough:0.58, jumps:0.44, narrow:0.92, surf:'gravel' },
        { name:'Gartheiniog',      km:14.7, speed:0.68, twist:0.66, rough:0.54, jumps:0.42, narrow:0.86, surf:'gravel' },
        { name:'Brenig — Power Stage', km:16.1, speed:0.74, twist:0.58, rough:0.56, jumps:0.46, narrow:0.84, surf:'gravel', power:true }
      ]
    },
    {
      id:'japan', name:'Rally Japan', country:'Aichi / Gifu', flag:'🇯🇵',
      surface:'tarmac', tyres:['tsoft','thard','twet'],
      blurb:'Damp, mossy mountain tarmac barely wider than the car, with unforgiving concrete drains on the inside of every corner.',
      palette:{ road:'#4d5560', ground:'#0b1512', accent:'#ff8fb1' },
      weather:{ base:'wet', rainChance:0.52, snowChance:0, fogChance:0.32, tempC:12 },
      stages:[
        { name:'Isegami\'s Tunnel',km:23.5, speed:0.58, twist:0.86, rough:0.30, jumps:0.14, narrow:0.94, surf:'tarmac' },
        { name:'Inabu Dam',        km:19.8, speed:0.62, twist:0.80, rough:0.28, jumps:0.16, narrow:0.90, surf:'tarmac' },
        { name:'Nukata Forest',    km:21.4, speed:0.60, twist:0.82, rough:0.34, jumps:0.18, narrow:0.92, surf:'tarmac' },
        { name:'Shitara Town',     km:12.6, speed:0.64, twist:0.76, rough:0.26, jumps:0.12, narrow:0.86, surf:'tarmac' },
        { name:'Lake Mikawa',      km:17.9, speed:0.66, twist:0.74, rough:0.28, jumps:0.14, narrow:0.88, surf:'tarmac' },
        { name:'Toyota City — Power Stage', km:13.2, speed:0.62, twist:0.78, rough:0.26, jumps:0.12, narrow:0.84, surf:'tarmac', power:true }
      ]
    },
    {
      id:'chile', name:'Rally Chile Bío Bío', country:'Concepción', flag:'🇨🇱',
      surface:'gravel', tyres:['gsoft','gmed','ghard'],
      blurb:'Fast, flowing, cambered gravel over farmland ridges. Grippy on the first pass, then it cleans into an ice rink.',
      palette:{ road:'#a98b63', ground:'#101a14', accent:'#ffe07a' },
      weather:{ base:'mild', rainChance:0.34, snowChance:0, fogChance:0.20, tempC:14 },
      stages:[
        { name:'Pulpería',         km:25.6, speed:0.82, twist:0.54, rough:0.50, jumps:0.60, narrow:0.62, surf:'gravel' },
        { name:'Rere',             km:20.3, speed:0.78, twist:0.60, rough:0.48, jumps:0.55, narrow:0.66, surf:'gravel' },
        { name:'María Las Cruces', km:17.1, speed:0.80, twist:0.56, rough:0.52, jumps:0.58, narrow:0.64, surf:'gravel' },
        { name:'Bío Bío',          km:28.4, speed:0.84, twist:0.50, rough:0.54, jumps:0.62, narrow:0.60, surf:'gravel' },
        { name:'Las Pataguas',     km:14.8, speed:0.76, twist:0.62, rough:0.46, jumps:0.50, narrow:0.68, surf:'gravel' },
        { name:'Laja — Power Stage',km:15.9, speed:0.82, twist:0.54, rough:0.50, jumps:0.58, narrow:0.62, surf:'gravel', power:true }
      ]
    }
  ];

  /* ---------- setup options ---------- */
  const SETUP = {
    susp: [
      { id:'soft',  name:'Soft / long travel', desc:'Soaks up rocks and ruts. Vague on smooth roads.' },
      { id:'bal',   name:'Balanced',           desc:'The engineers\' safe answer. Never wrong, never brilliant.' },
      { id:'stiff', name:'Stiff / low',        desc:'Razor sharp on smooth roads. Punishing when it gets rough.' }
    ],
    diff: [
      { id:'open',  name:'Open diff',   desc:'Kinder to tyres, easier to place on grip.' },
      { id:'mid',   name:'Medium lock', desc:'Middle ground.' },
      { id:'lock',  name:'Locked diff', desc:'Traction on the loose, eats rubber, fights you on tarmac.' }
    ],
    gear: [
      { id:'short', name:'Short ratios', desc:'Punches out of hairpins. Runs out of legs on the straights.' },
      { id:'mid',   name:'Standard',     desc:'Neutral.' },
      { id:'long',  name:'Long ratios',  desc:'Big top end for fast roads. Sluggish in the tight stuff.' }
    ],
    notes: [
      { id:'safe', name:'Detailed notes',   desc:'Every ditch called. Safer, marginally slower.' },
      { id:'bal',  name:'Standard notes',   desc:'Balanced rhythm.' },
      { id:'agg',  name:'Aggressive notes', desc:'Corners called one grade faster than they are. Fast — until it is not.' }
    ]
  };

  /* ---------- pace modes ---------- */
  const PACE = [
    { id:0, name:'NURSE IT',   short:'NURSE',  spd:0.930, risk:0.22, wear:0.55, heat:0.70, col:'#5fb0ff',
      radio:'Understood, bringing it home.' },
    { id:1, name:'CONSERVE',   short:'CONS',   spd:0.968, risk:0.52, wear:0.78, heat:0.85, col:'#63d6a0',
      radio:'Backing off, saving the tyres.' },
    { id:2, name:'RHYTHM',     short:'RHYTH',  spd:1.000, risk:1.00, wear:1.00, heat:1.00, col:'#d9e4ee',
      radio:'Okay, settled into a rhythm.' },
    { id:3, name:'PUSH',       short:'PUSH',   spd:1.021, risk:1.62, wear:1.28, heat:1.18, col:'#ffc857',
      radio:'Copy that — pushing now.' },
    { id:4, name:'ATTACK',     short:'ATTACK', spd:1.038, risk:2.55, wear:1.62, heat:1.38, col:'#ff5a3c',
      radio:'Everything I have got. Hold on.' }
  ];

  return { TYRES, CARS, ERAS, CREWS, RALLIES, SETUP, PACE };
})();
