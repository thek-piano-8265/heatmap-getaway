// 2D map drawing shared by the minimap and the debrief "case file".
export function drawMap(g, city, { size, center = null, scale = null, heatmap = null, route = null, turns = null, sim = null, rotate = 0 } = {}) {
  const ext = city.extent + 10;
  const s = scale ?? size / (ext * 2);
  const cx = center ? center.x : 0, cz = center ? center.z : 0;
  g.save();
  g.clearRect(0, 0, size, size);
  g.fillStyle = 'rgba(12,8,24,0.86)';
  g.fillRect(0, 0, size, size);
  g.translate(size / 2, size / 2);
  g.rotate(rotate);
  g.scale(s, s);
  g.translate(-cx, -cz);
  g.lineCap = 'round';

  // Streets.
  g.strokeStyle = '#3d3650';
  g.lineWidth = city.roadWidth * 0.8;
  for (const e of city.edges) {
    if (!e.open) continue;
    const a = city.nodes[e.a], b = city.nodes[e.b];
    g.beginPath(); g.moveTo(a.x, a.z); g.lineTo(b.x, b.z); g.stroke();
  }
  // Long-term heat.
  if (heatmap) {
    const mx = heatmap.max();
    for (const e of city.edges) {
      const v = heatmap.value(e.id) / mx;
      if (!e.open || v < 0.03) continue;
      const a = city.nodes[e.a], b = city.nodes[e.b];
      g.strokeStyle = `rgba(255,${Math.round(120 - v * 100)},60,${0.25 + v * 0.7})`;
      g.lineWidth = city.roadWidth * (0.3 + v * 0.5);
      g.beginPath(); g.moveTo(a.x, a.z); g.lineTo(b.x, b.z); g.stroke();
    }
  }
  // This run's route.
  if (route && route.length > 1) {
    g.strokeStyle = '#ff4fd8';
    g.lineWidth = 3.2 / s * (size > 300 ? 0.6 : 0.4);
    g.beginPath();
    g.moveTo(route[0][0], route[0][1]);
    for (const [x, z] of route) g.lineTo(x, z);
    g.stroke();
  }
  // Each intersection decision: red = the city read you, cyan = you surprised it.
  if (turns) {
    for (const t of turns) {
      const read = t.predicted === t.token;
      g.fillStyle = read ? '#ff3355' : '#36f1cd';
      g.beginPath(); g.arc(t.x, t.z, read ? 6 : 4 + Math.min(6, t.bits * 2), 0, Math.PI * 2); g.fill();
    }
  }
  // Safehouses.
  for (const sh of city.safehouses) {
    g.fillStyle = sh.open === false ? '#ff3355' : '#3cffb0';
    g.fillRect(sh.x - 7, sh.z - 7, 14, 14);
  }
  if (sim) {
    for (const r of sim.roadblocks) if (r.active) { g.fillStyle = '#ffcc22'; g.fillRect(r.x - 6, r.z - 6, 12, 12); }
    for (const b of sim.bags) if (b.alive) { g.fillStyle = '#4dff88'; g.beginPath(); g.arc(b.x, b.z, 5, 0, Math.PI * 2); g.fill(); }
    for (const c of sim.police) { g.fillStyle = Math.floor(performance.now() / 150) % 2 ? '#ff1030' : '#2f6bff'; g.beginPath(); g.arc(c.car.x, c.car.z, 6, 0, Math.PI * 2); g.fill(); }
    const p = sim.player;
    g.save(); g.translate(p.x, p.z); g.rotate(p.heading);
    g.fillStyle = '#ff3d9a'; g.beginPath(); g.moveTo(10, 0); g.lineTo(-7, 6); g.lineTo(-7, -6); g.closePath(); g.fill();
    g.restore();
  }
  g.restore();
}
