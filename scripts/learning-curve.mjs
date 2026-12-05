// Measures how fast the city learns two scripted drivers: node scripts/learning-curve.mjs [runs]
import { createCity } from '../src/world/city.js';
import { TurnPredictor } from '../src/ai/predictor.js';
import { Heatmap } from '../src/ai/heatmap.js';
import { Sim, DT } from '../src/game/sim.js';
import { Autopilot } from '../src/ai/autopilot.js';
const N = Number(process.argv[2] || 10);
const city = createCity();
const out = {};
for (const style of ['habit', 'chaos']) {
  const pred = new TurnPredictor(), heat = new Heatmap();
  const curve = [];
  let esc = 0, bits = 0, turns = 0;
  for (let r = 0; r < N; r++) {
    const sim = new Sim(city, pred, heat, { seed: 300 + r, heistIndex: r });
    const bot = new Autopilot(sim, { style, seed: 40 + r });
    let n = 0;
    while (sim.state === 'run' && n < 60 * 240) { sim.step(bot.controls(DT)); n++; }
    const s = sim.summary();
    curve.push(+(s.turns ? s.hits / s.turns : 0).toFixed(2));
    if (s.state === 'escaped') esc++;
    bits += s.bits; turns += s.turns;
    heat.decay(0.92);
  }
  out[style] = { readPerRun: curve, escapes: `${esc}/${N}`, bitsPerTurn: +(bits / turns).toFixed(2), trustSequence: +(pred.w[0] / (pred.w[0] + pred.w[1])).toFixed(2), habits: pred.habits(2) };
}
console.log(JSON.stringify(out, null, 1));
