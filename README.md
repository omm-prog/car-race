# APEX CIRCUIT — Sunset Grand Prix

A single-player, top-down 2D arcade circuit racer that runs entirely in the browser. No build step, no server, no dependencies — just open `index.html`.

Chase the last light around the 1.02 km Sunset Circuit, fight five AI rivals, drift to charge nitro, and set a personal best.


```https://omm-prog.github.io/car-race/```


## Play

1. Open `index.html` in a modern browser (Chrome, Edge, Firefox, or Safari).
2. Pick a car, difficulty and race distance from the main menu.
3. Hit **START RACE** (or press **Enter**) and beat the field to the checkered flag.

Everything is local, so the game also works offline and from a `file://` URL.

## Controls

| Action | Keyboard | Touch | Gamepad |
| --- | --- | --- | --- |
| Accelerate | `W` / `↑` | **GAS** | Right trigger |
| Brake / Reverse | `S` / `↓` | **BRAKE** | Left trigger |
| Steer | `A` `D` / `←` `→` | ◀ / ▶ | Left stick |
| Handbrake / Drift | `Space` | **DRIFT** | A / B |
| Nitro boost | `Shift` | **NITRO** | X / RB |
| Pause / Resume | `P` / `Esc` | Pause button | — |
| Mute | `M` | Speaker button | — |
| Confirm | `Enter` | Buttons | — |

- Touch controls appear automatically on touch devices; on-screen **Pause** and speaker buttons live in the top-right HUD.
- While boosting, throttle must be held. Nitro slowly trickles back, and drifting refills it much faster.
- Driving on the grass or gravel scrubs speed. Hitting the barriers costs momentum.

## Features

- **Three selectable cars** with distinct speed, acceleration, grip and handling:
  - **Vortex GT** — balanced V8 all-rounder
  - **Bandit 77** — agile turbo I4 that loves corners
  - **Sunfire RS** — high-top-speed V12 that demands respect
- **Five AI rivals** with individual skill, lane bias and a racing line, plus mild catch-up/rubber-banding.
- **Three difficulty levels** (Rookie, Pro, Legend) and **2 / 3 / 5 lap** race distances.
- **Arcade handling** — handbrake drifts, nitro boost, off-road drag, wall impacts, car-to-car collisions, sparks, smoke, skid marks and dust.
- **Full race HUD** — lap counter, race time, best lap, live position, live standings with gaps, minimap, analog-style speedometer, gear indicator, nitro gauge and drift hint.
- **Race flow** — countdown, lap and fastest-lap toasts, final-lap callout, projected rival finish times, results table with personal-best tracking, pause, restart, race again and change-car flows.
- **Procedural audio** — engine, tyre, wind and nitro are synthesized with the Web Audio API; no audio files. Sound can be muted at any time.
- **Local persistence** — selected car/difficulty/laps, mute state and per-car/difficulty/distance best times are stored in `localStorage`.
- **Responsive** — desktop, tablet and phone layouts, including dedicated portrait and landscape HUD arrangements.

## Tips

- Tap the handbrake while turning to rotate the car; hold the slide briefly to charge nitro, then release and hit **Nitro** on the next straight.
- Brake before tight corners instead of coasting in — the AI does the same with curvature-based speed planning.
- The grid starts behind the start/finish line, and your first lap includes that short run to the line.

## Project structure

```
index.html          Markup for menu, HUD, touch controls and overlays
css/style.css       Visual design, responsive layout and animations
js/utils.js         Math, color, formatting and canvas helpers
js/track.js         Track geometry, racing line, decorations and static map
js/audio.js         Web Audio engine and sound effects
js/car.js           Car specs, arcade physics, AI and car rendering
js/input.js         Keyboard, touch and gamepad input
js/render.js        Camera, canvas rendering, minimap, speedometer and FX
js/game.js          Game state, race flow, HUD, standings, results and storage
README.md           This file
```

## Technical notes

- All scripts are classic (non-module) files attached to a `window.Racer` namespace, so the game runs without CORS issues from `file://`.
- The track centreline is generated from a closed Catmull-Rom spline, smoothed, resampled to 640 arc-length samples, and rotated so sample `0` is the start/finish line.
- The entire static world (track surface, curbs, barriers, grass, trees, grandstand, grid boxes, signage) is pre-rendered once at 1.25× scale to an offscreen canvas; the frame loop only blits the visible camera region and draws dynamic cars, particles and skids.
- Physics runs in fixed maximum steps of 1/60 s inside `requestAnimationFrame`, with a delta cap for stability after tab switches.
- `localStorage` keys: `apex.settings.v1`, `apex.muted`, and `apex.record.v1.<carId>.<difficulty>.<laps>`.
- Audio is initialized on the first user gesture to satisfy browser autoplay policies.

## Debug / test hooks

`window.RacerGame` exposes `game`, `state`, `startRace()`, `skipCountdown()`, `pauseGame()`, `resumeGame()`, `goToMenu()`, `finishRace()`, `showResults()`, `getOrderedCars()` and `updateStandingsUI()`. Setting `RacerGame.game.autoPilot = true` during a race lets the player car drive itself with the AI controller, which is handy for smoke tests.

## Browser support

Tested in current desktop Chrome. Requires standard Canvas 2D, Web Audio, `localStorage`, `requestAnimationFrame` and CSS custom properties; any recent Chrome, Edge, Firefox or Safari should work.
