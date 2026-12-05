// Batch-simulate autopilot runs to tune difficulty: node scripts/balance.mjs [runs]
import { createCity } from '../src/world/city.js';
import { TurnPredictor } from '../src/ai/predictor.js';
import { Heatmap } from '../src/ai/heatmap.js';
import { Sim, DT } from '../src/game/sim.js';
import { Autopilot } from '../src/ai/autopilot.js';
const N = Number(process.argv[2] || 12);
const city = createCity();
for (const style of ['habit', 'chaos']) {
  const pred = new TurnPredictor(), heat = new Heatmap();
  const rows = [];
  for (let r = 0; r < N; r++) {
    const sim = new Sim(city, pred, heat, { seed: 100 + r, heistIndex: r });
    const bot = new Autopilot(sim, { style, seed: r });
    let n = 0;
    while (sim.state === 'run' && n < 60 * 300) { sim.step(bot.controls(DT)); n++; }
    const s = sim.summary();
    rows.push(s);
  }
  const avg = (f) => (rows.reduce((a, r) => a + f(r), 0) / rows.length).toFixed(2);
  const half = (k) => rows.slice(k * N / 2, (k + 1) * N / 2);
  const read = (rs) => (rs.reduce((a, r) => a + r.hits, 0) / Math.max(1, rs.reduce((a, r) => a + r.turns, 0))).toFixed(2);
  console.log(style, 'escaped', rows.filter((r) => r.state === 'escaped').length + '/' + N, 'time', avg((r) => r.time), 'turns', avg((r) => r.turns), 'read first/second half', read(half(0)), read(half(1)), 'timeouts', rows.filter((r) => r.state === 'run').length);
}
