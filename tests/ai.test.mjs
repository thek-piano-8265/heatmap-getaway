// Tests for the dispatcher, the drivers and the stakes system.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCity, nearestNode, astar } from '../src/world/city.js';
import { TurnPredictor } from '../src/ai/predictor.js';
import { Heatmap } from '../src/ai/heatmap.js';
import { rollout, roadblockThreshold, allowedTokens, bestOf } from '../src/ai/dispatcher.js';
import { PathDriver } from '../src/ai/driver.js';
import { makeCar, stepCar, collideSolids } from '../src/game/car.js';
import { Sim, DT } from '../src/game/sim.js';
import { recordRun } from '../src/game/profile.js';
import { makeRng } from '../src/core/rng.js';

const city = createCity();

test('rollout: first-step mass sums to 1 and follows a learned habit', () => {
  const p = new TurnPredictor();
  const node = city.nodes.find((n) => n.exits.every((e) => e !== null));
  for (let i = 0; i < 40; i++) p.observe(node.id, 0, allowedTokens(city, node.id, 0), 'R');
  const rng = makeRng(1);
  const { firstEdge, nodeMass } = rollout(city, p, node.id, 0, { samples: 200, rng: rng.next });
  const total = [...firstEdge.values()].reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, `mass ${total}`);
  const best = bestOf(firstEdge);
  assert.equal(best.key, node.exits[1], 'most likely exit is the right turn (south when heading east)');
  assert.ok(best.p > 0.6);
  assert.ok(nodeMass.size > 0);
});

test('roadblock confidence threshold relaxes as heat rises and never fires at 1 star', () => {
  assert.equal(roadblockThreshold(1), 1);
  for (let h = 2; h < 5; h++) assert.ok(roadblockThreshold(h + 1) < roadblockThreshold(h));
});

test('path driver reaches a far node without getting stuck', () => {
  const start = city.nodes[0], goal = city.nodes[city.nodes.length - 1];
  const car = makeCar('police', start.x, start.z, 0);
  const drv = new PathDriver(city, car);
  drv.setPath(astar(city, start.id, goal.id));
  for (let i = 0; i < 60 * 60 && !drv.done(); i++) {
    stepCar(car, drv.drive(DT), DT);
    collideSolids(car, city.solids);
  }
  assert.ok(drv.done(), 'driver finished its path within a minute');
  assert.equal(nearestNode(city, car.x, car.z).id, goal.id);
});

test('roadblocks are solid, expire and get removed from collision', () => {
  const sim = new Sim(city, new TurnPredictor(), new Heatmap(), { seed: 3 });
  const n = city.nodes.find((x) => x.exits[0] !== null);
  const before = sim.solids.length;
  sim.deployRoadblock(n.exits[0], n.id, 0.9);
  assert.equal(sim.solids.length, before + 1);
  assert.ok(sim.edgeBlocked(n.exits[0]));
  for (let i = 0; i < 60 * 25; i++) sim.updateRoadblocks(DT);
  assert.equal(sim.solids.length, before);
  assert.ok(!sim.edgeBlocked(n.exits[0]));
});

test('a getaway streak raises starting heat and pay, a bust resets it', () => {
  const prof = { runs: 0, escapes: 0, bank: 0, best: 0, streak: 0, history: [], heatmap: new Heatmap() };
  recordRun(prof, { state: 'escaped', cash: 1000, turns: 4, hits: 1 });
  recordRun(prof, { state: 'escaped', cash: 1000, turns: 4, hits: 1 });
  assert.equal(prof.streak, 2);
  const sim = new Sim(city, new TurnPredictor(), new Heatmap(), { seed: 4, streak: prof.streak });
  assert.equal(sim.heat, 3);
  assert.equal(sim.payMult, 2);
  recordRun(prof, { state: 'busted', cash: 0, turns: 4, hits: 1 });
  assert.equal(prof.streak, 0);
});
