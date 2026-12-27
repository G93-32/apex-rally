# APEX RALLY — Stage Command

A rally stage simulator in the spirit of Motorsport Manager, but for rallying: no career mode,
no contracts, no sponsors. You pick an era, a rally and a crew, and then you run six special
stages from the radio — tyres, setup, service time and pace instructions are your only controls.

**▶ Play it: https://g93-32.github.io/apex-rally/**

No build step and no network calls. The 3D stage view uses three.js, which is included in the
repository; everything else is plain HTML, CSS and JavaScript.

![The old flat view, then the 3D view in Finland, Sweden, Chile, Monte-Carlo and Wales](docs/3d-view.jpg)

A note on running it locally: opening `index.html` straight off disk works, but it will be
**silent** and use the classic flat view. The engine audio is an `AudioWorklet` and the 3D view is
a JavaScript module, and browsers refuse to load either over `file://`. Serve it over HTTP instead:

```bash
python -m http.server 8000
```

then open `http://localhost:8000`.

## What's in it

**Two eras of the WRC**

| | |
|---|---|
| **Rally1 (2024)** | Toyota GR Yaris Rally1, Hyundai i20 N Rally1, Ford Puma Rally1, plus Škoda Fabia RS Rally2 and Citroën C3 Rally2 privateers |
| **Group B (1986)** | Audi Sport quattro S1 E2, Lancia Delta S4, Peugeot 205 Turbo 16 E2, Ford RS200, MG Metro 6R4, Lancia Rally 037, Renault 5 Maxi Turbo, Citroën BX 4TC, Porsche 959 |

Group B cars are quicker where the roads are fast and roughly forty per cent more likely to
break, burn or leave the road. Rally1 cars are hybrid-assisted, better balanced and much
harder to destroy. Crews are fictional; the machinery is not.

**Eight rallies, six stages each** — Monte-Carlo, Sweden, Finland, Sardinia, Safari Kenya,
Wales, Japan and Chile. Every stage is generated from its own blueprint (how fast it flows,
how tight it twists, how badly it beats the car up) with a fixed seed, so Ouninpohja is the
same road every time you drive it — 33 km, 86 corners and a lot of crests.

## The simulation

- **Pace notes** are generated with the road and called ahead of the car — severity 1 to 6,
  linked corners, crests, jumps, water splashes and "do not cut".
- **Live timing is virtual.** Crews leave at two-minute intervals, so nobody is racing wheel
  to wheel. The board compares every crew at the same point on the road, exactly like a real
  rally broadcast. `FASTEST` means nobody has been quicker to where you are now.
- **Pace instructions** run from NURSE IT to ATTACK: about 11% in target speed between the
  extremes — rather less than that in actual stage time, because the car still has to
  accelerate and brake — against roughly twelve times the risk of an incident. Every
  instruction can end a rally; ATTACK is simply far likelier to.
- **Damage carries between stages.** Six components, a 45-minute service park, and repairs
  that cost more time than you have. Going over is ten seconds per minute.
- **Tyres, temperature, confidence and stamina** all move during a stage. Water temperature
  climbs with pace and falls with airflow, so a slow twisty stage in Sardinia with a bent
  radiator is a genuine problem.
- **Weather changes mid-stage.** Rain arriving at half distance ruins a hard-compound gamble.
- **Road position matters** on gravel: run early and you sweep the loose stuff for everybody
  behind you.
- **Super Rally** — crash out and you restart the next stage with a ten-minute penalty.
- **WRC points** — 25-18-15-12-10-8-6-4-2-1 plus 5-4-3-2-1 on the closing Power Stage, and a
  manufacturers' table at the end.

## Graphics and sound

The **ONBOARD** view is a real 3D scene built from the same segment data the simulation drives
on — the corner you see is the corner you are being timed through. Terrain, trees, rocks, grass,
gravel and the car are all generated in code, with no model or texture files. Each rally has its
own land, light and weather: acacias and red soil in Kenya, frozen lakes in Sweden, maples in
Japan, and headlights on the Turini at night. The ghost of the stage leader drives ahead of you.
**TRACKER** is the overhead map with every crew on it.

The `GFX` button steps through HIGH, MED, LOW and CLASSIC. CLASSIC is the original flat view, and
the game falls back to it by itself when WebGL 2 is not available. If the frame rate is low, the
3D view lowers its own resolution.

All sound is synthesised at runtime from the car's state — no audio files. Firing frequency
follows the real engine (five cylinders in the quattro S1, a naturally-aspirated V6 in the
Metro 6R4, 1.6 turbo fours in the Rally1 cars), plus turbo spool, anti-lag banging on the
overrun, dump valve, straight-cut gearbox whine, surface roar and wind. Turn it on from the
main menu or the `♪` button on the stage screen.

## Controls

| Key | |
|---|---|
| `1` – `5` | pace instruction, NURSE IT to ATTACK |
| `C` | cut the corners — faster, and how you find the rocks |
| `V` | switch onboard / tracker |
| `B` | switch chase / bonnet camera |
| `F` | follow the car on the tracker |
| `SPACE` | pause |
| `[` `]` | simulation speed |

## Files

```
index.html      screens
style.css       everything visual outside the canvas
js/data.js      cars, crews, rallies, tyres, pace modes
js/stage.js     stage generation — road, notes, geometry
js/sim.js       the simulation: speed model, incidents, damage, tyres, heat
js/event.js     rally weekend: entries, weather, service, classification, points
js/onboard.js   classic flat onboard camera (fallback)
js/3d/          3D stage view: onboard3d (road, terrain, camera), car, nature, realism
js/audio.js     synthesised engine and effects
js/app.js       screens, rendering, the live loop
```
