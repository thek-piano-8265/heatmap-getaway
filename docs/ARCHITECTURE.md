# Architecture notes

## Data flow per frame

```
input / autopilot ──controls──▶ Sim.step()  (fixed 1/60 s, may run 0..n times per frame)
                                  │
                                  ├─ stepCar + collisions (player, traffic, police)
                                  ├─ trackIntersections ──▶ TurnPredictor.observe()  (learn + score surprise)
                                  │                      └▶ prepareUpcoming(): predict() + rollout()
                                  ├─ updatePolice: chase (near) or A* to rollout target (far)
                                  ├─ updateRoadblocks: deploy on the most likely exit when confident
                                  ├─ bags, bust timer, safehouse check
                                  └─ events[] ─────────▶ HUD toasts, audio effects, recorder log
View.render(sim)   reads sim state only (never writes)
```

## Why the sim is separate

- **Testable:** `tests/core.test.mjs` runs complete autopilot runs in Node with no browser.
- **Tunable:** `scripts/balance.mjs` plays dozens of runs per second to tune police speed, bust time and roadblock thresholds.
- **Recordable:** in `?capture=1` the page exposes `__game.advance(n)`, so the recorder steps exactly 1/30 s per saved frame. The trailer is smooth even on a software renderer, and the soundtrack is rendered afterwards with `OfflineAudioContext` from the same synth code, using the logged speed, sirens and events.

## Intersections and turn tokens

Directions are 0 east, 1 south, 2 west, 3 north. Arriving with heading `inDir` and leaving with `outDir`
gives token `['S','R','U','L'][(outDir - inDir + 4) % 4]`. The sim notices you entering a node zone and
leaving it on a specific street, so the model only ever learns real decisions (including U-turns on a
street, which re-enter the same node from the other side).

## The prediction model

```
p_seq(t)   = interpolate(order 3 → 0 counts, λ = n/(n+2)), base uniform
p_place(t) = (count[node, inDir, t] + 0.5) / (N + 2)
p(t)       = (w_seq · p_seq + w_place · p_place) / (w_seq + w_place), renormalised over legal exits
after the turn: w_e ← w_e · exp(−0.6 · −ln p_e(actual)), normalised, floor 0.02
surprise   = −log2 p(actual)    (pays the bonus)
```

The dispatcher samples 120 two-turn futures from this model, keeping a copy of the turn history per
sample, so a rhythm like "L, L, R" carries into the look-ahead.

## Difficulty

| Parameter | Value | Where |
|---|---|---|
| Heat step | +1 star every 28 s, +0.22 per police hit, +0.15 per bag | `sim.js` |
| Roadblock confidence | 0.50 / 0.44 / 0.40 / 0.36 at 2–5 stars | `dispatcher.js` |
| Bust | within 8 m and under 4 m/s for 2.6 s | `sim.js` |
| Garages | open at 45 s, closed while any cop is within 48 m | `sim.js` |
| Police | accel 27, top speed 42 (player 34 / 46) | `car.js` |
