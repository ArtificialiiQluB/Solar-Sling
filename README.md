# Solar Sling

An easy-to-start, hard-to-end one-button gravitational slingshot ascent game built with vanilla HTML, CSS, JavaScript, and Canvas.

## Play

- **Hold** `Space` / `↑` / `W` / **Click** / **Tap** to latch onto the nearest anchor and orbit it.
- **Release** when the dotted launch preview lines up with the **gold arc** for a **PERFECT** boost and combo multiplier.
- Outrun the rising **Eclipse Storm** and climb to **1200m (Summit)** to unlock **Overdrive** endless mode.
- Toggle **Chaos Mode** on the title screen for a `2×` faster storm.

## Features

- Live autopilot background on the title screen
- 6 smoothly blended altitude sectors (`DAWN` → `THERMAL` → `GALE` → `PRISM` → `APEX` → `OVERDRIVE`)
- Progressive anchor types (`standard`, `crumble`, `mover`, `boost`, `phase`) and barrier gates
- Procedural Web Audio synthesizer (no external audio assets)
- Local `BEST` altitude line, ghost runner replay, and `localStorage` persistence
- Responsive layout with **Reduced Motion** and **High Contrast** settings

## Run Locally

```bash
python3 -m http.server 4173
```

Then open `http://127.0.0.1:4173/`.
