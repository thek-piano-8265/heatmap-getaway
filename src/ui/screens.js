// Title and debrief ("case file") screens.
import { drawMap } from './mapdraw.js';

const $ = (id) => document.getElementById(id);
const NAMES = { L: 'left', S: 'straight', R: 'right', U: 'a U-turn' };

export function showTitle(profile) {
  $('title').style.display = 'flex';
  $('debrief').style.display = 'none';
  const st = profile.predictor.stats;
  const acc = st.turns ? Math.round((st.hits / st.turns) * 100) : null;
  $('casefile-line').textContent = profile.runs
    ? `Case file: ${profile.runs} runs, ${profile.escapes} getaways, $${profile.bank.toLocaleString('en-US')} banked. The city reads ${acc}% of your turns.`
    : 'Case file: empty. The city has never seen you drive.';
}

export function hideScreens() {
  $('title').style.display = 'none';
  $('debrief').style.display = 'none';
}

export function showDebrief(summary, profile, city) {
  $('debrief').style.display = 'flex';
  const ok = summary.state === 'escaped';
  $('db-head').textContent = ok ? 'CLEAN GETAWAY' : 'BUSTED';
  $('db-head').className = ok ? 'good' : 'bad';
  const read = summary.turns ? Math.round((summary.hits / summary.turns) * 100) : 0;
  $('db-stats').innerHTML = [
    ['Turns', summary.turns],
    ['Read by the city', read + '%'],
    ['Surprise', summary.bits.toFixed(1) + ' bits'],
    ['Surprise bonus', '$' + summary.bonus.toLocaleString('en-US')],
    ['Getaway streak', summary.streak ? `${summary.streak} (pay x${1 + 0.5 * summary.streak})` : '0'],
    [ok ? 'Banked' : 'Lost', '$' + (ok ? summary.cash : summary.carried).toLocaleString('en-US')],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');

  const habits = profile.predictor.habits(3);
  $('db-habits').innerHTML = habits.length
    ? habits.map((h) => `<li>After <b>${h.ctx.split('').map((c) => NAMES[c]).join(', ')}</b> you take <b>${NAMES[h.token]}</b> ${Math.round(h.share * 100)}% of the time.</li>`).join('')
    : '<li>Not enough turns yet. Keep driving and the city will find your patterns.</li>';
  const trust = profile.predictor.w[0] / (profile.predictor.w[0] + profile.predictor.w[1]);
  $('db-trust').textContent = trust > 0.5
    ? `The city trusts your rhythm (${Math.round(trust * 100)}%) more than your favourite streets.`
    : `The city trusts your favourite streets (${Math.round((1 - trust) * 100)}%) more than your rhythm.`;

  const cv = $('db-map');
  drawMap(cv.getContext('2d'), city, { size: cv.width, heatmap: profile.heatmap, route: summary.route, turns: summary.turnLog });

  // Read-rate over the last runs.
  const sp = $('db-spark').getContext('2d');
  const h = profile.history.slice(-20);
  sp.clearRect(0, 0, 220, 50);
  sp.strokeStyle = '#ff3355'; sp.lineWidth = 2; sp.beginPath();
  h.forEach((v, i) => { const x = 5 + (i / Math.max(1, h.length - 1)) * 210, y = 45 - v * 40; i ? sp.lineTo(x, y) : sp.moveTo(x, y); });
  sp.stroke();
}
