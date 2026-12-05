// The "case file": everything the city remembers about you, kept in localStorage.
import { TurnPredictor } from '../ai/predictor.js';
import { Heatmap } from '../ai/heatmap.js';

const KEY = 'heatmap.casefile.v1';

export function loadProfile(storage = globalThis.localStorage) {
  let raw = null;
  try { raw = storage && JSON.parse(storage.getItem(KEY) || 'null'); } catch { raw = null; }
  return {
    predictor: new TurnPredictor(raw?.predictor),
    heatmap: new Heatmap(raw?.heatmap),
    runs: raw?.runs ?? 0,
    escapes: raw?.escapes ?? 0,
    bank: raw?.bank ?? 0,
    streak: raw?.streak ?? 0,
    best: raw?.best ?? 0,
    history: raw?.history ?? [], // per-run read-rate, for the "how well they know you" sparkline
  };
}

export function saveProfile(p, storage = globalThis.localStorage) {
  try {
    storage && storage.setItem(KEY, JSON.stringify({ predictor: p.predictor, heatmap: p.heatmap, runs: p.runs, escapes: p.escapes, bank: p.bank, streak: p.streak, best: p.best, history: p.history.slice(-30) }));
  } catch { /* private mode: play without memory */ }
}

export function burnProfile(storage = globalThis.localStorage) {
  try { storage && storage.removeItem(KEY); } catch { /* ignore */ }
  return loadProfile(storage);
}

export function recordRun(p, summary) {
  p.runs += 1;
  if (summary.state === 'escaped') { p.escapes += 1; p.bank += summary.cash; p.best = Math.max(p.best, summary.cash); p.streak = Math.min(3, p.streak + 1); }
  else p.streak = 0;
  p.history.push(summary.turns ? summary.hits / summary.turns : 0);
  p.heatmap.decay(0.92);
}
