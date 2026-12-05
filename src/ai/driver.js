// Path-following driver used by police, traffic and the demo autopilot.
// Pure pursuit on a list of graph nodes, with speed planning for corners.
import { angleDiff } from '../game/car.js';

export class PathDriver {
  constructor(city, car, { cruise = 1, cornerSlow = 0.55, lookahead = 10, lane = 0 } = {}) {
    this.lane = lane;
    this.city = city;
    this.car = car;
    this.path = [];
    this.k = 0;
    this.cruise = cruise;
    this.cornerSlow = cornerSlow;
    this.lookahead = lookahead;
    this.stuck = 0;
    this.reverseT = 0;
  }
  setPath(nodeIds) {
    this.path = nodeIds || [];
    this.k = 0;
    // Skip the first node if we're already past it.
    if (this.path.length > 1) {
      const n0 = this.city.nodes[this.path[0]], n1 = this.city.nodes[this.path[1]];
      const toN1 = Math.hypot(n1.x - this.car.x, n1.z - this.car.z);
      if (toN1 < Math.hypot(n1.x - n0.x, n1.z - n0.z)) this.k = 1;
    }
  }
  done() { return this.k >= this.path.length; }
  target() {
    if (this.done()) return null;
    return this.city.nodes[this.path[this.k]];
  }
  // Returns controls. `override` lets callers aim at an arbitrary point (e.g. the player).
  drive(dt, override = null) {
    const car = this.car;
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      return { throttle: -1, steer: (this._revSteer || 1), handbrake: false };
    }
    let tx, tz, corner = false;
    if (override) { tx = override.x; tz = override.z; }
    else {
      const t = this.target();
      if (!t) return { throttle: -0.3, steer: 0, handbrake: false };
      const d = Math.hypot(t.x - car.x, t.z - car.z);
      if (d < this.lookahead && this.k < this.path.length) {
        this.k++;
        return this.drive(dt, override);
      }
      tx = t.x; tz = t.z;
      if (this.lane && this.k > 0) {
        // Keep right: offset the target perpendicular to the segment we are on.
        const p = this.city.nodes[this.path[this.k - 1]];
        const sl = Math.hypot(t.x - p.x, t.z - p.z) || 1;
        const ux = (t.x - p.x) / sl, uz = (t.z - p.z) / sl;
        tx += -uz * this.lane; tz += ux * this.lane;
      }
      const nxt = this.path[this.k + 1];
      if (nxt !== undefined) {
        const n2 = this.city.nodes[nxt];
        const a1 = Math.atan2(t.z - car.z, t.x - car.x);
        const a2 = Math.atan2(n2.z - t.z, n2.x - t.x);
        corner = Math.abs(angleDiff(a1, a2)) > 0.5 && d < 26;
      }
    }
    const want = Math.atan2(tz - car.z, tx - car.x);
    const err = angleDiff(car.heading, want);
    const steer = Math.max(-1, Math.min(1, err * 2.2));
    let throttle = this.cruise * (Math.abs(err) > 1.2 ? 0.35 : 1);
    if (corner && car.speed > car.spec.maxSpeed * this.cornerSlow) throttle = -0.6;
    // Unstick: if we barely move while trying to, back up a bit.
    if (car.speed < 1.5 && throttle > 0) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt);
    if (this.stuck > 1.2) { this.stuck = 0; this.reverseT = 0.9; this._revSteer = -Math.sign(err) || 1; }
    return { throttle, steer, handbrake: Math.abs(err) > 1.1 && car.speed > 18 };
  }
}
