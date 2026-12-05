// The police dispatcher turns the predictor's guesses into plans:
//  - rollout(): Monte Carlo look-ahead of where you will be two intersections from now
//  - roadblock deployment on the exit it is most sure you will take
//  - intercept targets for cruisers (head to where you will be, not where you are)
import { TOKENS } from './predictor.js';
import { dirForToken, turnToken, otherEnd } from '../world/city.js';

export function allowedTokens(city, nodeId, inDir) {
  const n = city.nodes[nodeId];
  const out = [];
  for (let d = 0; d < 4; d++) if (n.exits[d] !== null) out.push(turnToken(inDir, d));
  return out.length ? out : TOKENS;
}

// Sample `samples` futures of `depth` turns starting at `nodeId` arriving with heading `inDir`.
// Returns probability mass per node reached and per edge taken.
export function rollout(city, predictor, nodeId, inDir, { depth = 2, samples = 160, rng = Math.random } = {}) {
  const nodeMass = new Map();
  const edgeMass = new Map();
  const firstEdge = new Map();
  for (let s = 0; s < samples; s++) {
    let node = nodeId, dir = inDir;
    const hist = predictor.history.slice();
    for (let k = 0; k < depth; k++) {
      const allowed = allowedTokens(city, node, dir);
      const { dist } = predictor.predict(node, dir, allowed, hist);
      const tok = sample(dist, rng);
      const outDir = dirForToken(dir, tok);
      const eid = city.nodes[node].exits[outDir];
      if (eid === null) break;
      edgeMass.set(eid, (edgeMass.get(eid) || 0) + 1 / samples);
      if (k === 0) firstEdge.set(eid, (firstEdge.get(eid) || 0) + 1 / samples);
      hist.push(tok);
      node = otherEnd(city, eid, node);
      dir = outDir;
      nodeMass.set(node, (nodeMass.get(node) || 0) + 1 / samples / depth * (k + 1));
    }
  }
  return { nodeMass, edgeMass, firstEdge };
}

export function bestOf(map) {
  let best = null, bv = -1;
  for (const [k, v] of map) if (v > bv) { bv = v; best = k; }
  return { key: best, p: bv };
}

function sample(dist, rng) {
  let r = rng();
  let last = null;
  for (const [t, p] of Object.entries(dist)) {
    last = t;
    r -= p;
    if (r <= 0) return t;
  }
  return last;
}

// Confidence the dispatcher needs before committing a roadblock, by heat level.
export function roadblockThreshold(heat) {
  return [1, 1, 0.5, 0.44, 0.4, 0.36][Math.max(0, Math.min(5, heat))];
}
