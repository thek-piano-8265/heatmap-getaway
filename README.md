# HEATMAP — the city learns how you drive

You pulled off the heist. Now you have to get the bag across a neon beach city at sunset.
The catch: **the police dispatcher is a learning model of you.** Every intersection it bets on your
next turn, drops roadblocks where it is surest and sends cruisers to where it thinks you will be,
not where you are. Turns it fails to predict pay a surprise bonus. The longer you play, the better
it knows you, so the only way to keep winning is to stop being yourself.

**Play in the browser:** https://thek-piano-8265.github.io/heatmap-getaway/
(no install, no account, no payment; keyboard or gamepad; desktop Chrome, Edge or Firefox)

![gameplay](docs/shot_gameplay.jpg)

## How it plays

| | |
|---|---|
| **Goal** | Survive until the garages open (0:45), shake every cop within ~50 m, and drive into a green beam. |
| **The read** | Red arrows on the road and the panel bottom-left show the city's bet on your next turn, live. |
| **Roadblocks** | When the bet is confident enough (threshold drops as heat rises) a barrier and a spike strip slide in on that exit as you arrive. Spikes cut your power for 6 s. |
| **Cruisers** | Up to five, one per heat star. Far away they *intercept* (A* to your predicted position two intersections ahead); close up they chase with lead. Stopping next to one for 2.6 s means you are busted. |
| **Surprise bonus** | Each turn pays `160 × surprise bits × heat`. Surprise is `−log2 p(your turn)` under the model: in plain words, a turn it gave 10 % pays about 4.5 times a turn it gave 60 %. The pop-up after every turn tells you what it gave that turn. |
| **Getaway streak** | Each clean getaway in a row (up to 3) starts the next run with one more heat star and pays ×1.5, ×2, ×2.5. One bust resets it. |
| **First runs** | The first two runs explain the read and the bonus at the first intersection, in the moment. |
| **Cash bags** | Green cubes on the street, +$1,500 each, but they raise the heat. |
| **Case file** | Everything the city learned is saved in your browser. The debrief shows your route, which turns were read (red) or surprised it (cyan), your streets across all runs, and plain-English habits it found ("after left, straight you take straight 75 % of the time"). You can burn the file and start fresh. |

**Controls:** `W A S D` or arrows to drive · `Space` handbrake (drift) · `H` case-file heat view on the road · `X` x-ray: the dispatcher's look-ahead as red pillars and every cruiser's plan as a line ·
`M` mute · `Esc` pause · `R` restart run. Gamepad: left stick steer, RT/LT throttle/brake, A handbrake.

## The AI in the game (models and what each one does)

All models run locally in the browser, learn online after every turn and persist in `localStorage`.
Nothing is sent over the network.

| Model | File | What it does |
|---|---|---|
| **Sequence expert** — variable-order Markov model, orders 0–3, interpolated smoothing (λ = n/(n+2)) | `src/ai/predictor.js` | Predicts your next turn token (Left / Straight / Right / U-turn) from your last 1–3 turns. Finds rhythms like "two lefts then a right". |
| **Place expert** — per-intersection, per-arrival-direction counts with add-½ smoothing | `src/ai/predictor.js` | Remembers where *you* go from each corner across runs (favourite streets, favourite shortcuts). |
| **Hedge mixer** — multiplicative weights on log-loss (η = 0.6) | `src/ai/predictor.js` | Learns which expert to trust for this player; the bar under the read panel shows the split. |
| **Monte Carlo look-ahead** — 120 sampled futures, 2 turns deep | `src/ai/dispatcher.js` | Turns one-step predictions into a probability map of where you will be next, for roadblocks and intercepts. |
| **Dispatcher policy** — heat-dependent confidence thresholds | `src/ai/dispatcher.js`, `src/game/sim.js` | Decides when to commit a roadblock and which predicted node each cruiser covers (spread over the top three). |
| **A\* intercept planner + pure-pursuit drivers** | `src/world/city.js`, `src/ai/driver.js` | Route police and traffic on the road graph, avoid active roadblocks, slow for corners, unstick themselves. |
| **Long-term heatmap** — street usage with 0.92 per-run decay | `src/ai/heatmap.js` | Your all-time street usage, drawn on the debrief map and on the road with `H`; decays so changing habits pays off. |

Why it is fun rather than unfair: the model's bet is always visible, so every intersection is a small
mind game. You can play into it, bluff it, or burn your own habits on purpose. The scoring rewards
exactly the thing the model is worst at.

## How it was built (tools, models and what each one did)

This is an AI-built entry: the game was made with a coding agent, and every line of it was reviewed and tested before it was kept.

| Tool / model | What it did |
|---|---|
| **Claude (Anthropic), via Claude Code** | Wrote and refactored the game code (`src/`, `scripts/`, `tools/`), the 12 Node tests, the balance script, the README and the architecture notes, working from a design brief; ran the tests and the headless smoke runs and fixed what they found. |
| **Offline scripts (no model)** | `tools/record.py` renders the trailer frame by frame and synthesises its soundtrack offline; `scripts/balance.mjs` batch-simulates runs. |
| **three.js (open source)** | Rendering library, vendored in `vendor/`. |

The in-game models listed above are small statistical learners written by hand; they are not generated assets and no generative model runs while you play.

## Run it locally

It is a static site with no build step. Serve the folder with any static server:

```bash
python -m http.server 8080        # or: npx http-server -p 8080
# open http://localhost:8080/
```

Opening `index.html` straight from disk will not work, because browsers block ES modules on `file://`.

URL options: `?autoplay=habit` or `?autoplay=chaos` lets the demo driver play;
`?cinematic=1` hides all text (for trailers); `?capture=1` turns on frame-exact recording (see below).

## Tests and tools

```bash
npm test                      # 12 Node tests: city graph, turn maths, predictor learning, Hedge trust shift,
                              # save/load, collision, rollout mass, roadblock gating and expiry,
                              # driver path following, streak stakes, full autopilot runs
node scripts/balance.mjs 12   # batch-simulates runs for a predictable and a chaotic driver
python tools/smoke.py . out 20          # headless browser run, errors + fps + screenshots
python tools/record.py . out full       # frame-exact trailer: every frame + offline soundtrack -> mp4
```

The simulation runs at a fixed 60 Hz step and never touches the renderer, so the same code runs the
game, the Node tests, the balance script and the recorder.

## Architecture

```
index.html, style.css         HUD and screens (DOM), import map -> vendor/three.module.min.js
src/main.js                   boot, state machine (title/attract -> run -> debrief), fixed-step loop, recorder API
src/core/rng.js               seeded PRNG (mulberry32) for a reproducible city and tests
src/world/city.js             road graph, street removal with connectivity check, solids, A*, turn maths
src/game/sim.js               one run: player, police, traffic, intersections, learning hooks, roadblocks, bust/escape
src/game/car.js               arcade car model (grip, drift, steering authority), circle-vs-box and car-car collision
src/game/input.js             keyboard + gamepad -> analog controls
src/game/profile.js           the case file in localStorage
src/ai/predictor.js           sequence expert, place expert, Hedge mixer, habit extraction
src/ai/dispatcher.js          look-ahead rollouts, roadblock thresholds
src/ai/driver.js              path-following driver (police, traffic, autopilot)
src/ai/autopilot.js           demo driver with 'habit' and 'chaos' styles
src/ai/heatmap.js             long-term street usage
src/render/scene.js           three.js view: procedural city, sky shader, dusk-to-night, cars, markers, heat overlay
src/audio/audio.js            WebAudio synth: engine, siren, effects, synthwave loop layered by heat; offline render to WAV
src/ui/hud.js, screens.js, mapdraw.js   HUD, title, debrief, minimap and case-file map
tests/*.test.mjs              Node test suite (12 tests)
scripts/balance.mjs           difficulty tuning
tools/smoke.py, record.py     headless QA and trailer capture (Python + Playwright + ffmpeg)
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What is reused

- [three.js](https://threejs.org) r170, MIT licence, vendored in `vendor/` (see `vendor/THREE_LICENSE.txt`).
- Everything else (code, procedural city, geometry, window textures, music and sound) was written for this hackathon.
  There are no image, model or audio files: the city, cars and soundtrack are generated at runtime.
- No characters, maps, music or other assets from any existing game. The city is an original procedural grid.

## Licence

MIT, see [LICENSE](LICENSE).
