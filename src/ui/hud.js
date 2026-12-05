// DOM heads-up display. In cinematic mode (?cinematic=1) every text element is
// hidden and only graphic elements (bars, arrows, stars, map) stay on screen.
import { drawMap } from './mapdraw.js';
import { SAFE_OPENS_AT } from '../game/sim.js';

const $ = (id) => document.getElementById(id);
const ARROW = { L: '⬅', S: '⬆', R: '➡', U: '⬇' };

export class Hud {
  constructor(city) {
    this.city = city;
    this.mini = $('minimap').getContext('2d');
    this.toastT = 0;
    this.shownCash = 0;
    this.tutorial = false;
    this.firstTurn = true;
  }
  show(on) { $('hud').style.display = on ? 'block' : 'none'; }
  update(sim, dt) {
    this.shownCash += (sim.cash - this.shownCash) * Math.min(1, dt * 8);
    $('cash').textContent = '$' + Math.round(this.shownCash).toLocaleString('en-US');
    const stars = $('stars').children;
    for (let i = 0; i < 5; i++) stars[i].classList.toggle('on', i < sim.heat);

    // The city's read on your next turn.
    const up = sim.upcoming;
    for (const tok of ['L', 'S', 'R', 'U']) {
      const row = $('read-' + tok);
      const p = up && up.dist[tok] !== undefined ? up.dist[tok] : null;
      row.style.opacity = p === null ? 0.15 : 1;
      row.querySelector('.bar i').style.width = ((p || 0) * 100).toFixed(0) + '%';
      row.querySelector('.pct').textContent = p === null ? '' : Math.round(p * 100) + '%';
    }
    $('trust').style.width = ((up?.trust ?? 0.5) * 100).toFixed(0) + '%';

    const left = Math.max(0, SAFE_OPENS_AT - sim.t);
    $('garage').textContent = left > 0 ? `Garages open in 0:${String(Math.ceil(left)).padStart(2, '0')}` : (sim.nearestCop > 48 ? 'Garages open: get to a green beam' : 'Garages shut while cops are close');
    $('bust').style.width = Math.min(100, (sim.bustT / 2) * 100) + '%';
    $('flat').style.display = sim.flatT > 0 ? 'block' : 'none';

    drawMap(this.mini, this.city, { size: 200, center: sim.player, scale: 0.42, sim, rotate: -sim.player.heading - Math.PI / 2 });

    this.toastT -= dt;
    if (this.toastT <= 0) $('toast').classList.remove('on');
  }
  toast(text, kind = '', secs = 2.2) {
    const t = $('toast');
    t.textContent = text;
    t.className = 'on ' + kind;
    this.toastT = secs;
  }
  floatGain(text, good) {
    const el = document.createElement('div');
    el.className = 'gain ' + (good ? 'good' : 'bad');
    el.textContent = text;
    $('gains').appendChild(el);
    setTimeout(() => el.remove(), 1600);
  }
  event(e) {
    if (e.type === 'turn') {
      const surprised = e.predicted !== e.token;
      this.floatGain(`${ARROW[e.token]} +$${e.gain.toLocaleString('en-US')} · it gave that ${Math.round(e.p * 100)}%`, surprised);
      if (this.tutorial && this.firstTurn) {
        this.firstTurn = false;
        this.toast(surprised ? `Surprise! It only gave that turn ${Math.round(e.p * 100)}%. Unexpected turns pay more.` : `Read you: it gave that turn ${Math.round(e.p * 100)}%. Do the unexpected.`, surprised ? 'good' : 'warn', 3.5);
      }
      $('readflash').className = surprised ? 'miss' : 'hit';
      setTimeout(() => ($('readflash').className = ''), 350);
    }
    if (e.type === 'roadblock') this.toast(`Roadblock: the city was ${Math.round(e.conf * 100)}% sure`, 'warn');
    if (e.type === 'spikes') this.toast('Spike strip: tyres shredded', 'warn');
    if (e.type === 'bag') this.toast(`Cash bag +$${e.value.toLocaleString('en-US')}`, 'good', 1.2);
  }
}
