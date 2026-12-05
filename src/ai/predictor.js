// The city's model of you.
//
// Two experts guess your next turn at every intersection:
//   1. SequenceExpert - a variable-order Markov model (orders 0..3) over your recent
//      turn tokens (L/S/R/U), blended by interpolated smoothing.
//   2. PlaceExpert    - where-you-go-from-here counts per intersection and arrival
//      direction, remembered across runs (your spatial habits).
// A Hedge (multiplicative weights) mixer learns online which expert to trust for
// *this* player, using log-loss. Everything is updated after every single turn.
//
// No network calls: the model lives in the browser and is persisted in localStorage.

export const TOKENS = ['L', 'S', 'R', 'U'];
const MAX_ORDER = 3;

export class SequenceExpert {
  constructor(state) {
    this.counts = state?.counts ?? {}; // ctx -> {L,S,R,U}
  }
  predict(history) {
    let p = { L: 0.25, S: 0.25, R: 0.25, U: 0.25 };
    for (let k = 0; k <= MAX_ORDER; k++) {
      if (history.length < k) break;
      const ctx = k === 0 ? '' : history.slice(-k).join('');
      const c = this.counts[ctx];
      if (!c) continue;
      const n = c.L + c.S + c.R + c.U;
      const lam = n / (n + 2);
      const q = {};
      for (const t of TOKENS) q[t] = lam * (c[t] / n) + (1 - lam) * p[t];
      p = q;
    }
    return p;
  }
  update(history, token) {
    for (let k = 0; k <= MAX_ORDER; k++) {
      if (history.length < k) break;
      const ctx = k === 0 ? '' : history.slice(-k).join('');
      const c = (this.counts[ctx] ??= { L: 0, S: 0, R: 0, U: 0 });
      c[token] += 1;
    }
  }
  toJSON() { return { counts: this.counts }; }
}

export class PlaceExpert {
  constructor(state) {
    this.counts = state?.counts ?? {}; // `${node}:${inDir}` -> {L,S,R,U}
  }
  key(node, inDir) { return `${node}:${inDir}`; }
  predict(node, inDir) {
    const c = this.counts[this.key(node, inDir)];
    const p = {};
    const n = c ? c.L + c.S + c.R + c.U : 0;
    for (const t of TOKENS) p[t] = ((c?.[t] ?? 0) + 0.5) / (n + 2);
    return p;
  }
  update(node, inDir, token) {
    const c = (this.counts[this.key(node, inDir)] ??= { L: 0, S: 0, R: 0, U: 0 });
    c[token] += 1;
  }
  toJSON() { return { counts: this.counts }; }
}

export class TurnPredictor {
  constructor(state = {}) {
    this.seq = new SequenceExpert(state.seq);
    this.place = new PlaceExpert(state.place);
    this.w = state.w ?? [1, 1];          // Hedge weights for [seq, place]
    this.eta = 0.6;                       // Hedge learning rate
    this.history = [];                    // turn tokens of the current run
    this.stats = state.stats ?? { turns: 0, hits: 0, bits: 0 };
  }

  // Distribution over the tokens that are actually possible at this intersection.
  predict(node, inDir, allowed, history = this.history) {
    const a = this.seq.predict(history);
    const b = this.place.predict(node, inDir);
    const wsum = this.w[0] + this.w[1];
    const out = {};
    let z = 0;
    for (const t of allowed) {
      out[t] = (this.w[0] * a[t] + this.w[1] * b[t]) / wsum;
      z += out[t];
    }
    for (const t of allowed) out[t] /= z;
    return { dist: out, experts: { seq: renorm(a, allowed), place: renorm(b, allowed) }, trust: this.w[0] / wsum };
  }

  // Learn from the turn the player really made. Returns surprise in bits.
  observe(node, inDir, allowed, token) {
    const { dist, experts } = this.predict(node, inDir, allowed);
    const bits = -Math.log2(Math.max(1e-6, dist[token]));
    const best = argmax(dist);
    this.stats.turns += 1;
    this.stats.bits += bits;
    if (best === token) this.stats.hits += 1;
    // Hedge update on each expert's log-loss, then keep weights bounded.
    const lossA = -Math.log(Math.max(1e-6, experts.seq[token]));
    const lossB = -Math.log(Math.max(1e-6, experts.place[token]));
    this.w[0] *= Math.exp(-this.eta * lossA);
    this.w[1] *= Math.exp(-this.eta * lossB);
    const s = this.w[0] + this.w[1];
    this.w = [Math.max(0.02, this.w[0] / s), Math.max(0.02, this.w[1] / s)];
    this.seq.update(this.history, token);
    this.place.update(node, inDir, token);
    this.history.push(token);
    if (this.history.length > 32) this.history.shift();
    return { bits, predicted: best, p: dist[token], dist };
  }

  newRun() { this.history = []; }

  // Human-readable habits for the debrief ("after L,L you go R 80% of the time").
  habits(limit = 3) {
    const rows = [];
    for (const [ctx, c] of Object.entries(this.seq.counts)) {
      if (ctx.length < 2) continue;
      const n = c.L + c.S + c.R + c.U;
      if (n < 3) continue;
      const t = argmax(c);
      rows.push({ ctx, token: t, share: c[t] / n, n });
    }
    rows.sort((x, y) => y.share * Math.log(1 + y.n) - x.share * Math.log(1 + x.n));
    return rows.slice(0, limit);
  }

  toJSON() {
    return { seq: this.seq.toJSON(), place: this.place.toJSON(), w: this.w, stats: this.stats };
  }
}

function renorm(p, allowed) {
  let z = 0;
  const o = {};
  for (const t of allowed) z += p[t];
  for (const t of allowed) o[t] = p[t] / z;
  return o;
}

export function argmax(obj) {
  let best = null, bv = -Infinity;
  for (const [k, v] of Object.entries(obj)) if (v > bv) { bv = v; best = k; }
  return best;
}
