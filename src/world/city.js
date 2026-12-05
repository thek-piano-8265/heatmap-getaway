// City model: a grid road graph with a few streets removed (keeping it connected),
// solid blocks for collision, heist spots and safehouses. Pure data, no rendering,
// so it can be unit-tested in Node.
import { makeRng } from '../core/rng.js';

export const DIRS = [
  { dx: 1, dz: 0 },  // 0 east
  { dx: 0, dz: 1 },  // 1 south
  { dx: -1, dz: 0 }, // 2 west
  { dx: 0, dz: -1 }, // 3 north
];

export function createCity({ seed = 'afterglow', size = 8, spacing = 64, roadWidth = 14, removeRatio = 0.14 } = {}) {
  const rng = makeRng(seed);
  const half = (size - 1) / 2;
  const nodes = [];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      nodes.push({ id: j * size + i, i, j, x: (i - half) * spacing, z: (j - half) * spacing, exits: [null, null, null, null] });
    }
  }
  const nodeAt = (i, j) => (i < 0 || j < 0 || i >= size || j >= size ? null : nodes[j * size + i]);

  // Full grid first.
  const edges = [];
  const link = (a, b, dir) => {
    const e = { id: edges.length, a: a.id, b: b.id, dir, len: spacing, open: true };
    edges.push(e);
    a.exits[dir] = e.id;
    b.exits[(dir + 2) % 4] = e.id;
  };
  for (const n of nodes) {
    const east = nodeAt(n.i + 1, n.j);
    const south = nodeAt(n.i, n.j + 1);
    if (east) link(n, east, 0);
    if (south) link(n, south, 1);
  }

  // Remove some interior streets, keep every node at degree >= 2 and the graph connected.
  const target = Math.floor(edges.length * removeRatio);
  let removed = 0;
  const order = edges.map((e) => e.id);
  for (let k = order.length - 1; k > 0; k--) {
    const r = Math.floor(rng.next() * (k + 1));
    [order[k], order[r]] = [order[r], order[k]];
  }
  for (const id of order) {
    if (removed >= target) break;
    const e = edges[id];
    const a = nodes[e.a], b = nodes[e.b];
    if (degree(a) <= 2 || degree(b) <= 2) continue;
    e.open = false;
    a.exits[e.dir] = null;
    b.exits[(e.dir + 2) % 4] = null;
    if (!connected(nodes, edges)) {
      e.open = true;
      a.exits[e.dir] = e.id;
      b.exits[(e.dir + 2) % 4] = e.id;
      continue;
    }
    removed++;
  }

  // Solid rectangles (axis-aligned) for collision: city blocks, filled gaps of removed streets, outer walls.
  const solids = [];
  const hw = roadWidth / 2;
  for (let j = 0; j < size - 1; j++) {
    for (let i = 0; i < size - 1; i++) {
      const a = nodeAt(i, j), c = nodeAt(i + 1, j + 1);
      solids.push({ x0: a.x + hw, z0: a.z + hw, x1: c.x - hw, z1: c.z - hw, kind: 'block', i, j });
    }
  }
  for (const e of edges) {
    if (e.open) continue;
    const a = nodes[e.a], b = nodes[e.b];
    if (e.dir === 0) solids.push({ x0: a.x + hw, z0: a.z - hw, x1: b.x - hw, z1: a.z + hw, kind: 'gap' });
    else solids.push({ x0: a.x - hw, z0: a.z + hw, x1: a.x + hw, z1: b.z - hw, kind: 'gap' });
  }
  const ext = half * spacing + hw;
  const wall = 40;
  solids.push({ x0: -ext - wall, z0: -ext - wall, x1: ext + wall, z1: -ext, kind: 'edge' });
  solids.push({ x0: -ext - wall, z0: ext, x1: ext + wall, z1: ext + wall, kind: 'edge' });
  solids.push({ x0: -ext - wall, z0: -ext, x1: -ext, z1: ext, kind: 'edge' });
  solids.push({ x0: ext, z0: -ext, x1: ext + wall, z1: ext, kind: 'edge' });

  // Heist spots near the west side, safehouses spread on the far side.
  const heistSpots = [nodeAt(1, 1), nodeAt(1, size - 2), nodeAt(2, Math.floor(size / 2))].map((n) => n.id);
  const safehouses = [nodeAt(size - 1, 0), nodeAt(size - 1, size - 1), nodeAt(size - 2, Math.floor(size / 2))].map((n, k) => ({ id: k, node: n.id, x: n.x, z: n.z }));

  return { seed, size, spacing, roadWidth, nodes, edges, solids, heistSpots, safehouses, extent: ext, nodeAt };
}

export function degree(n) {
  return n.exits.filter((e) => e !== null).length;
}

function connected(nodes, edges) {
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) {
    const n = nodes[stack.pop()];
    for (const eid of n.exits) {
      if (eid === null) continue;
      const e = edges[eid];
      const o = e.a === n.id ? e.b : e.a;
      if (!seen.has(o)) { seen.add(o); stack.push(o); }
    }
  }
  return seen.size === nodes.length;
}

export function otherEnd(city, edgeId, nodeId) {
  const e = city.edges[edgeId];
  return e.a === nodeId ? e.b : e.a;
}

// Direction (0..3) you travel when leaving `nodeId` along `edgeId`.
export function exitDir(city, nodeId, edgeId) {
  return city.nodes[nodeId].exits.indexOf(edgeId);
}

// Relative turn token from heading `inDir` (direction of travel when arriving) to `outDir`.
export function turnToken(inDir, outDir) {
  const d = (outDir - inDir + 4) % 4;
  return ['S', 'R', 'U', 'L'][d];
}

export function dirForToken(inDir, token) {
  const d = { S: 0, R: 1, U: 2, L: 3 }[token];
  return (inDir + d) % 4;
}

export function nearestNode(city, x, z) {
  const half = (city.size - 1) / 2;
  const i = Math.max(0, Math.min(city.size - 1, Math.round(x / city.spacing + half)));
  const j = Math.max(0, Math.min(city.size - 1, Math.round(z / city.spacing + half)));
  return city.nodeAt(i, j);
}

// A* over the open road graph; `edgeCost(edge)` lets callers penalise roads (e.g. roadblocks).
export function astar(city, startId, goalId, edgeCost = () => 0) {
  if (startId === goalId) return [startId];
  const g = new Map([[startId, 0]]);
  const came = new Map();
  const goal = city.nodes[goalId];
  const h = (id) => Math.abs(city.nodes[id].x - goal.x) + Math.abs(city.nodes[id].z - goal.z);
  const open = [{ id: startId, f: h(startId) }];
  const closed = new Set();
  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (open[k].f < open[bi].f) bi = k;
    const cur = open.splice(bi, 1)[0].id;
    if (cur === goalId) {
      const path = [cur];
      let c = cur;
      while (came.has(c)) { c = came.get(c); path.push(c); }
      return path.reverse();
    }
    if (closed.has(cur)) continue;
    closed.add(cur);
    for (const eid of city.nodes[cur].exits) {
      if (eid === null) continue;
      const e = city.edges[eid];
      const nb = e.a === cur ? e.b : e.a;
      const cost = g.get(cur) + e.len + edgeCost(e);
      if (cost < (g.has(nb) ? g.get(nb) : Infinity)) {
        g.set(nb, cost);
        came.set(nb, cur);
        open.push({ id: nb, f: cost + h(nb) });
      }
    }
  }
  return null;
}

export function edgeBetween(city, aId, bId) {
  for (const eid of city.nodes[aId].exits) {
    if (eid === null) continue;
    const e = city.edges[eid];
    if ((e.a === aId && e.b === bId) || (e.b === aId && e.a === bId)) return eid;
  }
  return null;
}
