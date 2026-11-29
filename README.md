# Skywright — Contraption Yard

[![competition](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/c/best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/danilsamchenckodmitrievich-netizen/skywright-contraption-yard/rank.svg)](https://make.fun/c/best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/danilsamchenckodmitrievich-netizen/skywright-contraption-yard/reward.svg)](https://make.fun/c/best-physics-sandbox-game-20261129-0300)

A complete 2D physics sandbox game that plays offline in a desktop browser
from its own files — pure JavaScript and Canvas, no libraries, no network.

## What it is

Build contraptions from planks, crates, motor wheels, steel balls, balloons,
rockets, ropes and red anchor pins, then let them loose: a Verlet physics
engine with breakable joints, box contacts, sleeping crates, blasts and wind
runs the whole yard. Grab any part mid-flight and throw it around.

## Modes

- **Free Build** — pure sandbox, no score.
- **Tower Topple** — knock all 6 crates off the platform (+10 each, +50
  bonus) by swinging the pendulum ball on its rope.
- **Gap Crossing** — drive a motor wheel across the pit and up the ramp to
  the red flag (+100).
- **Sky High** — lift a crate, plank or wheel 300 px up (+50). A lone ball
  does not count.

## Controls

- Mouse: pick a tool on the left — drag to lay planks and ropes, click to
  drop everything else. Parts snap to red pins.
- Space: play / pause. Arrow keys: drive the wheels. R: reset. C: clear.
  M: sound. H: help. 1–9, 0, E: pick a tool.
- Wind and gravity sliders sit in the top bar.

## Play it

```sh
node serve.ts
# open http://localhost:8080
```

## Hand it in

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` copies `game/` and `screenshots/` to the output directory and
writes `dossier.json` with `buildDossier` from `vendor/makefun-game.ts`.
