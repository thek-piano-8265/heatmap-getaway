// Boot + state machine: title (attract mode) -> run -> debrief -> run ...
import { createCity } from './world/city.js';
import { Sim, DT } from './game/sim.js';
import { Input } from './game/input.js';
import { loadProfile, saveProfile, recordRun, burnProfile } from './game/profile.js';
import { TurnPredictor } from './ai/predictor.js';
import { Heatmap } from './ai/heatmap.js';
import { Autopilot } from './ai/autopilot.js';
import { View } from './render/scene.js';
import { Hud } from './ui/hud.js';
import { Audio } from './audio/audio.js';
import { showTitle, showDebrief, hideScreens } from './ui/screens.js';

const params = new URLSearchParams(location.search);
let AUTOPLAY = params.get('autoplay'); // 'chaos' | 'habit' : the demo driver plays for you
const CAPTURE = params.get('capture') === '1'; // frame-exact recording, driven from outside
if (params.get('cinematic') === '1') document.body.classList.add('cinematic');

const city = createCity();
let profile = loadProfile();
const view = new View(document.getElementById('view'), city);
const hud = new Hud(city);
const input = new Input();
const audio = new Audio();

let mode = 'title';
let sim = null, bot = null, endT = 0, paused = false, runCount = 0;
let attract = null, attractBot = null;
let lastControls = { throttle: 0, steer: 0, handbrake: false };

function newAttract() {
  attract = new Sim(city, new TurnPredictor(), new Heatmap(), { seed: 99 + runCount, heistIndex: runCount });
  attractBot = new Autopilot(attract, { style: 'chaos', seed: 5 + runCount });
}

function toTitle() {
  mode = 'title';
  hud.show(false);
  newAttract();
  showTitle(profile);
}

function startRun() {
  if (!CAPTURE) audio.start();
  hideScreens();
  runCount++;
  sim = new Sim(city, profile.predictor, profile.heatmap, { seed: (Date.now() & 0xffff) + runCount, heistIndex: profile.runs, streak: profile.streak });
  hud.tutorial = profile.runs < 2;
  hud.firstTurn = true;
  bot = AUTOPLAY ? new Autopilot(sim, { style: AUTOPLAY, seed: runCount }) : null;
  mode = 'run';
  paused = false;
  hud.show(true);
  hud.toast(sim.streak ? `Getaway streak ${sim.streak}: more heat from the start, pay x${sim.payMult}` : 'Red arrows = the city\'s bet on your next turn. Turn where it does not expect.', '', 4);
}

function endRun() {
  const s = sim.summary();
  recordRun(profile, s);
  saveProfile(profile);
  mode = 'debrief';
  hud.show(false);
  showDebrief(s, profile, city);
  window.__game.lastSummary = s;
}

document.getElementById('start-btn').addEventListener('click', startRun);
document.getElementById('again-btn').addEventListener('click', startRun);
document.getElementById('burn-btn').addEventListener('click', () => { profile = burnProfile(); toTitle(); });

let last = performance.now(), acc = 0, fpsAcc = 0, frames = 0;
const rec = { t: 0, track: [], events: [] };
const SFX = (e) => (e.type === 'turn' ? (e.predicted !== e.token ? 'surprise' : '') : e.type);

function frame(now) {
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  fpsAcc += real; frames++;
  if (fpsAcc > 1) { window.__game.fps = frames / fpsAcc; fpsAcc = 0; frames = 0; }
  tick(real, input.takePressed());
  requestAnimationFrame(frame);
}

function tick(real, pressed) {
  if (pressed.has('KeyH')) view.heatOverlay = !view.heatOverlay;
  if (pressed.has('KeyX')) view.xray = !view.xray;
  if (pressed.has('KeyM')) audio.toggleMute();
  const go = pressed.has('Enter') || pressed.has('Pad0') || pressed.has('Pad9');

  if (mode === 'title') {
    if (go) startRun();
    acc += real;
    while (acc >= DT) { attract.step(attractBot.controls(DT)); acc -= DT; }
    if (attract.state !== 'run') newAttract();
    attract.events.length = 0;
    view.render(attract, real, {});
  } else if (mode === 'run') {
    if (pressed.has('Escape') || pressed.has('KeyP') || pressed.has('Pad9')) { paused = !paused; document.body.classList.toggle('paused', paused); }
    if (pressed.has('KeyR')) { startRun(); }
    if (!paused) {
      acc += real;
      while (acc >= DT) {
        lastControls = bot ? bot.controls(DT) : input.controls(DT);
        sim.step(lastControls);
        acc -= DT;
      }
    }
    for (const e of sim.events) {
      hud.event(e);
      audio.sfx(SFX(e));
      if (CAPTURE) rec.events.push({ t: rec.t, type: SFX(e) });
    }
    if (CAPTURE) rec.track.push({ t: rec.t, speed: sim.player.speed, throttle: lastControls.throttle, cop: sim.nearestCop ?? 999, heat: sim.heat, run: sim.state === 'run' });
    sim.events.length = 0;
    hud.update(sim, real);
    audio.update(sim, lastControls.throttle);
    view.render(sim, paused ? 0 : real, { profileHeat: profile.heatmap });
    if (sim.state !== 'run') {
      endT += real;
      if (endT === real) hud.toast(sim.state === 'escaped' ? 'CLEAN GETAWAY' : 'BUSTED', sim.state === 'escaped' ? 'good big' : 'bad big', 3);
      if (endT > 1.8) { endT = 0; endRun(); }
    }
  } else if (mode === 'debrief') {
    if (go) startRun();
    if (pressed.has('Escape')) toTitle();
    view.render(sim, real, { profileHeat: profile.heatmap });
  }
  if (CAPTURE) rec.t += real;
}

// Train the case file quickly without rendering (used by the recorder to show a city that already knows you).
function train(runs, style) {
  for (let r = 0; r < runs; r++) {
    const s = new Sim(city, profile.predictor, profile.heatmap, { seed: 500 + r, heistIndex: r });
    const b = new Autopilot(s, { style, seed: 900 + r });
    let n = 0;
    while (s.state === 'run' && n < 60 * 240) { s.step(b.controls(DT)); n++; }
    recordRun(profile, s.summary());
  }
  saveProfile(profile);
}

window.__game = {
  fps: 0, view, get mode() { return mode; }, get sim() { return sim; }, start: startRun, profile: () => profile,
  // Recorder API (capture mode only).
  advance(n = 1, dt = 1 / 30, keys = []) { for (let i = 0; i < n; i++) tick(dt, new Set(i === 0 ? keys : [])); },
  setStyle(style) { AUTOPLAY = style; },
  train, rec, burn() { profile = burnProfile(); },
  async soundtrack() { const wav = await audio.renderOffline(rec.t + 0.5, rec.track, rec.events, 32000); let b = ''; for (let i = 0; i < wav.length; i += 0x8000) b += String.fromCharCode.apply(null, wav.subarray(i, i + 0x8000)); return btoa(b); },
};
toTitle();
if (AUTOPLAY && !CAPTURE) startRun();
if (!CAPTURE) requestAnimationFrame(frame);
