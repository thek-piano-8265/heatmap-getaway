// Game simulation: everything that happens in a run, independent of rendering.
// Runs at a fixed 60 Hz step so it is deterministic for tests and the demo recorder.
import { makeCar, stepCar, collideSolids, collideCars } from './car.js';
import { PathDriver } from '../ai/driver.js';
import { allowedTokens, rollout, bestOf, roadblockThreshold } from '../ai/dispatcher.js';
import { astar, nearestNode, exitDir, otherEnd, turnToken, edgeBetween } from '../world/city.js';
import { makeRng } from '../core/rng.js';

export const DT = 1 / 60;
const HEAT_SECONDS = 28;
const BUST_TIME = 2.6;
const SAFE_RADIUS = 10;
const SAFE_CLEAR = 48;
export const SAFE_OPENS_AT = 45; // seconds until the crew opens the garages
const BAG_VALUE = 1500;
const CHASE_RADIUS = 55;       // cruisers switch from intercept to direct chase
const BUST_RADIUS = 8, BUST_SPEED = 4;
const RB_ARM_FAR = 34, RB_ARM_NEAR = 14; // roadblock deploys while you are this far from the corner
const RB_AT = 0.42, SPIKES_AT = 0.3;     // along the exit street
const RB_LIFETIME = 22, FLAT_TIME = 6;
const SURPRISE_PAY = 160;      // $ per bit of surprise per heat star
export const STREAK_MAX = 3;   // consecutive getaways raise the stakes

export class Sim {
  constructor(city, predictor, heatmap, { seed = 1, heistIndex = 0, traffic = 14, streak = 0 } = {}) {
    this.city = city;
    this.predictor = predictor;
    this.heatmap = heatmap;
    this.rng = makeRng(seed);
    this.t = 0;
    this.state = 'run'; // run | busted | escaped
    this.events = [];
    this.cash = 12000;
    this.bonus = 0;
    this.streak = Math.min(STREAK_MAX, streak);
    this.heatProgress = this.streak;       // a hot streak starts with stars already on you
    this.payMult = 1 + 0.5 * this.streak;   // ...and pays more
    this.bustT = 0;
    this.flatT = 0;
    this.roadblocks = [];
    this.rbCooldown = 6;
    this.police = [];
    this.traffic = [];
    this.turnLog = [];   // per-turn record for the debrief
    this.route = [];     // breadcrumb of player positions
    this.upcoming = null; // { node, inDir, dist, trust }
    this.solids = city.solids.slice();

    const start = city.nodes[city.heistSpots[heistIndex % city.heistSpots.length]];
    const startEdgeDir = start.exits.findIndex((e) => e !== null);
    this.player = makeCar('player', start.x, start.z, startEdgeDir * Math.PI / 2);
    this.inNode = start.id;
    this.inDir = startEdgeDir; // pretend we arrived heading out
    this.curEdge = null;
    this.lastNode = start.id;
    predictor.newRun();
    this.prepareUpcoming(start.id, this.inDir);

    this.bags = [];
    for (let k = 0; k < 4; k++) this.spawnBag();
    for (let k = 0; k < traffic; k++) this.spawnTraffic();
  }

  get heat() { return Math.min(5, 1 + Math.floor(this.heatProgress)); }

  // ---------------------------------------------------------------- spawning
  farNode(minDist, preferMass = null) {
    const p = this.player;
    let cands = this.city.nodes.filter((n) => Math.hypot(n.x - p.x, n.z - p.z) > minDist);
    if (!cands.length) cands = this.city.nodes;
    if (preferMass && preferMass.size) {
      cands.sort((a, b) => (preferMass.get(b.id) || 0) - (preferMass.get(a.id) || 0));
      return cands[0];
    }
    return this.rng.pick(cands);
  }

  spawnPolice() {
    const n = this.farNode(this.t < 10 ? 200 : 140);
    const dir = n.exits.findIndex((e) => e !== null);
    const car = makeCar('police', n.x, n.z, dir * Math.PI / 2);
    const cop = { car, driver: new PathDriver(this.city, car, { cruise: 1, cornerSlow: 0.6 }), mode: 'intercept', plan: 0, id: this.police.length };
    this.police.push(cop);
    this.events.push({ type: 'spawn', x: n.x, z: n.z });
  }

  spawnBag() {
    const open = this.city.edges.filter((e) => e.open);
    const e = this.rng.pick(open);
    const a = this.city.nodes[e.a], b = this.city.nodes[e.b];
    const f = this.rng.range(0.3, 0.7);
    this.bags.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, alive: true, t: 0 });
  }

  updateBags() {
    const p = this.player;
    for (const g of this.bags) {
      if (!g.alive) continue;
      if (Math.hypot(g.x - p.x, g.z - p.z) < 4.5) {
        g.alive = false;
        this.cash += BAG_VALUE;
        this.heatProgress += 0.15;
        this.events.push({ type: 'bag', value: BAG_VALUE });
      }
    }
    if (this.bags.filter((g) => g.alive).length < 3) {
      this.bags = this.bags.filter((g) => g.alive);
      this.spawnBag();
    }
  }

  spawnTraffic() {
    const n = this.rng.pick(this.city.nodes);
    const car = makeCar('traffic', n.x, n.z, 0);
    car.color = this.rng.int(0, 5);
    const drv = new PathDriver(this.city, car, { cruise: 0.7, cornerSlow: 0.5, lookahead: 9, lane: 3.6 });
    const t = { car, driver: drv };
    this.routeTraffic(t);
    this.traffic.push(t);
  }

  routeTraffic(t) {
    const from = nearestNode(this.city, t.car.x, t.car.z);
    const to = this.rng.pick(this.city.nodes);
    t.driver.setPath(astar(this.city, from.id, to.id, () => this.rng.next() * 40) || [from.id]);
  }

  // ---------------------------------------------------------------- main step
  step(controls) {
    if (this.state !== 'run') return;
    const dt = DT;
    this.t += dt;
    this.heatProgress += dt / HEAT_SECONDS;
    const p = this.player;

    const c = { ...controls };
    if (this.flatT > 0) { this.flatT -= dt; c.throttle = Math.min(c.throttle, 0.45); }
    stepCar(p, c, dt);
    const wallHit = collideSolids(p, this.solids);
    if (wallHit > 14) this.crash(wallHit, 'wall');

    for (const t of this.traffic) {
      if (t.driver.done()) this.routeTraffic(t);
      stepCar(t.car, t.driver.drive(dt), dt);
      collideSolids(t.car, this.solids);
      const hit = collideCars(p, t.car);
      if (hit > 12) this.crash(hit, 'traffic');
    }

    this.updatePolice(dt);
    this.trackIntersections();
    this.updateRoadblocks(dt);
    this.updateBags();
    this.checkBustAndEscape(dt);

    if (Math.floor(this.t * 4) !== Math.floor((this.t - dt) * 4)) this.route.push([p.x, p.z]);
    const wanted = Math.min(5, this.heat);
    if (this.t > 5 && this.police.length < wanted) this.spawnPolice();
  }

  crash(impact, what) {
    if (this.t - this.player.lastHit < 0.6) return;
    this.player.lastHit = this.t;
    const loss = Math.min(900, Math.round(impact * 18));
    this.cash = Math.max(0, this.cash - loss);
    this.events.push({ type: 'crash', what, impact, loss });
  }

  // ---------------------------------------------------------------- police
  updatePolice(dt) {
    const p = this.player;
    for (const cop of this.police) {
      const car = cop.car;
      const d = Math.hypot(p.x - car.x, p.z - car.z);
      cop.plan -= dt;
      if (d < CHASE_RADIUS) {
        cop.mode = 'chase';
        const lead = Math.min(0.6, d / (CHASE_RADIUS + 5));
        const ctl = cop.driver.drive(dt, { x: p.x + p.vx * lead, z: p.z + p.vz * lead });
        stepCar(car, ctl, dt);
      } else {
        if (cop.mode === 'chase' || cop.plan <= 0 || cop.driver.done()) {
          cop.mode = 'intercept';
          cop.plan = 0.9 + this.rng.next() * 0.4;
          const goal = this.interceptNode(cop);
          const from = nearestNode(this.city, car.x, car.z);
          cop.goal = goal;
          cop.driver.setPath(astar(this.city, from.id, goal, (e) => (this.edgeBlocked(e.id) ? 1e5 : 0)) || [from.id]);
        }
        stepCar(car, cop.driver.drive(dt), dt);
      }
      collideSolids(car, this.solids);
      const hit = collideCars(p, car);
      if (hit > 8) { this.heatProgress += 0.22; this.crash(hit * 0.6, 'police'); }
    }
    for (let a = 0; a < this.police.length; a++)
      for (let b = a + 1; b < this.police.length; b++) collideCars(this.police[a].car, this.police[b].car);
  }

  interceptNode(cop) {
    const up = this.upcoming;
    if (!up) return nearestNode(this.city, this.player.x, this.player.z).id;
    // Spread cruisers across the most likely nodes of the look-ahead.
    const ranked = [...(up.future?.nodeMass || new Map())].sort((a, b) => b[1] - a[1]);
    if (!ranked.length) return up.node;
    return ranked[Math.min(ranked.length - 1, cop.id % 3)][0];
  }

  edgeBlocked(edgeId) {
    return this.roadblocks.some((r) => r.edge === edgeId && r.active);
  }

  // ---------------------------------------------------------------- learning
  nodeZone(n, p, pad = 2) {
    const hw = this.city.roadWidth / 2 + pad;
    return Math.abs(p.x - n.x) < hw && Math.abs(p.z - n.z) < hw;
  }

  trackIntersections() {
    const p = this.player;
    const city = this.city;
    if (this.inNode !== null) {
      const n = city.nodes[this.inNode];
      if (this.nodeZone(n, p, 3)) return;
      // Left the intersection: which way?
      const dx = p.x - n.x, dz = p.z - n.z;
      const outDir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 2) : (dz > 0 ? 1 : 3);
      const eid = n.exits[outDir];
      if (eid === null) return; // squeezed somewhere odd; wait
      const token = turnToken(this.inDir, outDir);
      if (this.upcoming && this.upcoming.node === n.id) {
        const allowed = allowedTokens(city, n.id, this.inDir);
        const r = this.predictor.observe(n.id, this.inDir, allowed, token);
        const gain = Math.round(SURPRISE_PAY * r.bits * this.heat * this.payMult);
        this.cash += gain;
        this.bonus += gain;
        this.turnLog.push({ node: n.id, x: n.x, z: n.z, token, predicted: r.predicted, p: r.p, bits: r.bits, gain, dist: r.dist, t: this.t });
        this.events.push({ type: 'turn', token, predicted: r.predicted, p: r.p, bits: r.bits, gain });
      }
      this.heatmap.add(eid);
      this.curEdge = eid;
      this.lastNode = n.id;
      this.inNode = null;
      this.prepareUpcoming(otherEnd(city, eid, n.id), outDir);
      return;
    }
    // On an edge: did we reach either end?
    const e = city.edges[this.curEdge];
    for (const nid of [e.a, e.b]) {
      const n = city.nodes[nid];
      if (this.nodeZone(n, p)) {
        this.inNode = nid;
        this.inDir = (exitDir(city, nid, this.curEdge) + 2) % 4;
        if (!this.upcoming || this.upcoming.node !== nid || this.upcoming.inDir !== this.inDir) this.prepareUpcoming(nid, this.inDir);
        return;
      }
    }
  }

  prepareUpcoming(nodeId, inDir) {
    const allowed = allowedTokens(this.city, nodeId, inDir);
    const pr = this.predictor.predict(nodeId, inDir, allowed);
    const future = rollout(this.city, this.predictor, nodeId, inDir, { depth: 2, samples: 120, rng: this.rng.next });
    this.upcoming = { node: nodeId, inDir, dist: pr.dist, trust: pr.trust, future, deployed: false };
  }

  // ---------------------------------------------------------------- roadblocks
  updateRoadblocks(dt) {
    this.rbCooldown -= dt;
    const up = this.upcoming;
    const p = this.player;
    if (up && !up.deployed && this.heat >= 2 && this.rbCooldown <= 0) {
      const n = this.city.nodes[up.node];
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      const active = this.roadblocks.filter((r) => r.active).length;
      if (d < RB_ARM_FAR && d > RB_ARM_NEAR && active < this.heat - 1) {
        const best = bestOf(up.future.firstEdge);
        if (best.key !== null && best.p >= roadblockThreshold(this.heat)) this.deployRoadblock(best.key, up.node, best.p);
        up.deployed = true;
      }
    }
    for (const r of this.roadblocks) {
      if (!r.active) continue;
      r.age += dt;
      r.rise = Math.min(1, r.rise + dt * 2.2);
      if (r.age > RB_LIFETIME) {
        r.active = false;
        this.solids.splice(this.solids.indexOf(r.solid), 1);
      } else if (!r.spiked && Math.hypot(p.x - r.sx, p.z - r.sz) < 6) {
        r.spiked = true;
        this.flatT = FLAT_TIME;
        this.events.push({ type: 'spikes' });
      }
    }
  }

  deployRoadblock(edgeId, fromNode, conf) {
    const e = this.city.edges[edgeId];
    const a = this.city.nodes[fromNode];
    const b = this.city.nodes[otherEnd(this.city, edgeId, fromNode)];
    const f = RB_AT;
    const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
    const hw = this.city.roadWidth / 2;
    const horiz = e.dir === 0;
    const solid = horiz ? { x0: x - 1.5, z0: z - hw, x1: x + 1.5, z1: z + hw, kind: 'roadblock' } : { x0: x - hw, z0: z - 1.5, x1: x + hw, z1: z + 1.5, kind: 'roadblock' };
    // Spike strip a little in front of the barrier.
    const s = SPIKES_AT;
    const r = { edge: edgeId, x, z, horiz, solid, active: true, age: 0, rise: 0, conf, sx: a.x + (b.x - a.x) * s, sz: a.z + (b.z - a.z) * s, spiked: false };
    this.solids.push(solid);
    this.roadblocks.push(r);
    this.rbCooldown = 7 - this.heat;
    this.events.push({ type: 'roadblock', conf, x, z });
  }

  // ---------------------------------------------------------------- end states
  checkBustAndEscape(dt) {
    const p = this.player;
    let nearest = Infinity;
    for (const cop of this.police) nearest = Math.min(nearest, Math.hypot(cop.car.x - p.x, cop.car.z - p.z));
    this.nearestCop = nearest;
    if (nearest < BUST_RADIUS && p.speed < BUST_SPEED) this.bustT += dt; else this.bustT = Math.max(0, this.bustT - dt * 0.7);
    if (this.bustT > BUST_TIME) {
      this.state = 'busted';
      this.events.push({ type: 'busted' });
      return;
    }
    for (const s of this.city.safehouses) {
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      s.open = nearest > SAFE_CLEAR && this.t >= SAFE_OPENS_AT;
      if (d < SAFE_RADIUS && s.open) {
        this.state = 'escaped';
        this.safehouse = s.id;
        this.events.push({ type: 'escaped', safehouse: s.id });
        return;
      }
    }
  }

  summary() {
    const turns = this.turnLog.length;
    const hits = this.turnLog.filter((r) => r.predicted === r.token).length;
    const bits = this.turnLog.reduce((a, r) => a + r.bits, 0);
    return { state: this.state, time: this.t, streak: this.streak, carried: Math.round(this.cash), cash: this.state === 'escaped' ? Math.round(this.cash * this.payMult) : 0, bonus: this.bonus, turns, hits, bits, heat: this.heat, turnLog: this.turnLog, route: this.route };
  }
}

export { edgeBetween };
