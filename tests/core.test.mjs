import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCity, astar, degree, turnToken, dirForToken } from '../src/world/city.js';
import { TurnPredictor } from '../src/ai/predictor.js';
import { Heatmap } from '../src/ai/heatmap.js';
import { Sim, DT } from '../src/game/sim.js';
import { Autopilot } from '../src/ai/autopilot.js';
import { makeCar, stepCar, collideSolids } from '../src/game/car.js';
import { makeRng } from '../src/core/rng.js';

test('city is connected, has no dead ends and is reproducible', () => {
  const a = createCity({ seed: 'afterglow' });
  const b = createCity({ seed: 'afterglow' });
  assert.deepEqual(a.edges.map((e) => e.open), b.edges.map((e) => e.open));
  for (const n of a.nodes) assert.ok(degree(n) >= 2, `node ${n.id} degree`);
  for (const n of a.nodes) assert.ok(astar(a, 0, n.id), `path to ${n.id}`);
  assert.ok(a.edges.some((e) => !e.open), 'some streets removed');
});

test('turn tokens round-trip', () => {
  for (let i = 0; i < 4; i++) for (let o = 0; o < 4; o++) assert.equal(dirForToken(i, turnToken(i, o)), o);
  assert.equal(turnToken(0, 1), 'R'); // east -> south is a right turn (+z is screen-down)
  assert.equal(turnToken(0, 3), 'L');
});

test('predictor learns a habit and gets less surprised', () => {
  const p = new TurnPredictor();
  const allowed = ['L', 'S', 'R'];
  const pattern = ['L', 'L', 'R'];
  let early = 0, late = 0;
  for (let i = 0; i < 120; i++) {
    const tok = pattern[i % 3];
    const r = p.observe(i % 7, i % 4, allowed, tok);
    if (i < 12) early += r.bits;
    if (i >= 108) late += r.bits;
  }
  assert.ok(late < early * 0.4, `late ${late.toFixed(2)} vs early ${early.toFixed(2)}`);
  const h = p.habits(1)[0];
  assert.ok(h && h.share > 0.9);
});

test('hedge mixer shifts trust to the expert that fits', () => {
  // Same turn at the same place, but no sequence pattern: place expert should win.
  const p = new TurnPredictor();
  const toks = ['L', 'S', 'R'];
  const rng = makeRng(3);
  for (let i = 0; i < 200; i++) {
    const node = rng.int(0, 4);
    p.observe(node, 0, toks, toks[node % 3]);
  }
  const { trust } = p.predict(0, 0, toks);
  assert.ok(trust < 0.5, `sequence trust ${trust}`);
});

test('predictor state survives JSON round-trip', () => {
  const p = new TurnPredictor();
  for (let i = 0; i < 20; i++) p.observe(1, 0, ['L', 'R'], i % 2 ? 'L' : 'R');
  const q = new TurnPredictor(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(q.predict(1, 0, ['L', 'R'], []).dist, p.predict(1, 0, ['L', 'R'], []).dist);
  assert.equal(q.stats.turns, 20);
});

test('cars cannot drive through buildings', () => {
  const city = createCity();
  const car = makeCar('player', city.nodes[0].x, city.nodes[0].z, Math.PI / 4);
  for (let i = 0; i < 600; i++) {
    stepCar(car, { throttle: 1, steer: 0, handbrake: false }, DT);
    collideSolids(car, city.solids);
  }
  for (const b of city.solids) {
    const inside = car.x > b.x0 + 0.5 && car.x < b.x1 - 0.5 && car.z > b.z0 + 0.5 && car.z < b.z1 - 0.5;
    assert.ok(!inside, 'car ended inside a solid');
  }
});

test('a full autopilot run ends, learns turns and never throws', () => {
  const city = createCity();
  const predictor = new TurnPredictor();
  const heat = new Heatmap();
  const results = [];
  for (let run = 0; run < 3; run++) {
    const sim = new Sim(city, predictor, heat, { seed: run + 1, heistIndex: run });
    const bot = new Autopilot(sim, { style: 'habit', seed: run });
    let steps = 0;
    while (sim.state === 'run' && steps < 60 * 240) { sim.step(bot.controls(DT)); steps++; }
    results.push(sim.summary());
  }
  const turns = results.reduce((a, r) => a + r.turns, 0);
  assert.ok(turns > 10, `turns observed ${turns}`);
  assert.ok(predictor.stats.turns === turns);
  console.log(results.map((r) => `${r.state} t=${r.time.toFixed(0)} turns=${r.turns} hits=${r.hits} bits=${r.bits.toFixed(1)}`).join(' | '));
});
