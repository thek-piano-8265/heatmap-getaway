// Demo / test driver for the player car. `style` sets how predictable it is:
//  'habit'  - picks turns from a fixed personal rhythm (after a right it usually goes straight, ...)
//  'chaos'  - picks any legal turn uniformly at random
// Both wander turn by turn until the garages open, then route to a safehouse with A*.
// Used by the attract mode, the tests, the balance/learning scripts and the trailer recorder.
import { PathDriver } from './driver.js';
import { astar, nearestNode, dirForToken, otherEnd } from '../world/city.js';
import { allowedTokens } from './dispatcher.js';
import { makeRng } from '../core/rng.js';
import { SAFE_OPENS_AT } from '../game/sim.js';

// The scripted "creature of habit": next-turn weights given the previous turn.
const RHYTHM = {
  '': { R: 0.5, S: 0.35, L: 0.15 },
  R: { S: 0.7, L: 0.2, R: 0.1 },
  S: { R: 0.6, S: 0.3, L: 0.1 },
  L: { S: 0.5, R: 0.4, L: 0.1 },
  U: { S: 0.6, R: 0.3, L: 0.1 },
};

export class Autopilot {
  constructor(sim, { style = 'chaos', seed = 7 } = {}) {
    this.sim = sim;
    this.style = style;
    this.rng = makeRng(seed);
    this.driver = new PathDriver(sim.city, sim.player, { cruise: 1, cornerSlow: 0.62, lookahead: 8 });
    this.replanT = 0;
    this.goal = null;
    this.decidedFor = null;
    this.lastTok = '';
  }

  controls(dt) {
    const sim = this.sim;
    const homeward = sim.t > SAFE_OPENS_AT - 5 && sim.nearestCop > 60;
    if (homeward) return this.goHome(dt);
    this.goal = null;
    const up = sim.upcoming;
    if (up && this.decidedFor !== up.node + ':' + up.inDir) {
      this.decidedFor = up.node + ':' + up.inDir;
      const tok = this.chooseTurn(up.node, up.inDir);
      const eid = sim.city.nodes[up.node].exits[dirForToken(up.inDir, tok)];
      const next = otherEnd(sim.city, eid, up.node);
      this.driver.setPath([up.node, next]);
      this.driver.k = 0;
      this.lastTok = tok;
    }
    return this.driver.drive(dt);
  }

  chooseTurn(node, inDir) {
    let allowed = allowedTokens(this.sim.city, node, inDir).filter((t) => t !== 'U');
    // Treat a roadblocked exit as closed.
    allowed = allowed.filter((t) => !this.sim.edgeBlocked(this.sim.city.nodes[node].exits[dirForToken(inDir, t)]));
    if (!allowed.length) return 'U';
    if (this.style === 'chaos') return this.rng.pick(allowed);
    const w = RHYTHM[this.lastTok] || RHYTHM[''];
    let z = 0;
    for (const t of allowed) z += w[t] || 0.05;
    let r = this.rng.next() * z;
    for (const t of allowed) { r -= w[t] || 0.05; if (r <= 0) return t; }
    return allowed[allowed.length - 1];
  }

  goHome(dt) {
    const sim = this.sim;
    this.replanT -= dt;
    if (this.replanT <= 0 || this.driver.done()) {
      this.replanT = 1.2;
      const from = nearestNode(sim.city, sim.player.x, sim.player.z);
      if (this.goal === null) this.goal = this.rng.pick(sim.city.safehouses).node;
      const path = astar(sim.city, from.id, this.goal, (e) => (sim.edgeBlocked(e.id) ? 1e5 : this.rng.next() * 30));
      this.driver.setPath(path || [from.id]);
    }
    return this.driver.drive(dt);
  }
}
