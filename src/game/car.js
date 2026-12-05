// Arcade car model shared by the player, police and traffic.
// Heading 0 points to +x; positive steer turns towards +z (clockwise seen from above).
export const CAR_PRESETS = {
  player: { accel: 34, maxSpeed: 46, reverse: 14, brake: 60, drag: 0.35, grip: 7.5, driftGrip: 1.4, turn: 2.6, radius: 2.4 },
  police: { accel: 27, maxSpeed: 42, reverse: 12, brake: 55, drag: 0.35, grip: 8.0, driftGrip: 2.0, turn: 2.4, radius: 2.5 },
  traffic: { accel: 12, maxSpeed: 16, reverse: 8, brake: 40, drag: 0.5, grip: 9, driftGrip: 9, turn: 2.2, radius: 2.3 },
};

export function makeCar(kind, x, z, heading = 0) {
  return { kind, spec: CAR_PRESETS[kind], x, z, heading, vx: 0, vz: 0, steer: 0, speed: 0, hits: 0, lastHit: 0 };
}

// controls: { throttle: -1..1, steer: -1..1, handbrake: bool }
export function stepCar(car, controls, dt) {
  const s = car.spec;
  const fx = Math.cos(car.heading), fz = Math.sin(car.heading);
  let vLong = car.vx * fx + car.vz * fz;
  let vLat = -car.vx * fz + car.vz * fx;

  const th = controls.throttle;
  if (th > 0) vLong += (vLong < 0 ? s.brake : s.accel) * th * dt;
  else if (th < 0) vLong -= (vLong > 0.5 ? s.brake : s.reverse) * -th * dt;
  vLong -= vLong * s.drag * dt;
  vLong = Math.max(-s.maxSpeed * 0.35, Math.min(s.maxSpeed, vLong));

  const grip = controls.handbrake ? s.driftGrip : s.grip;
  vLat *= Math.exp(-grip * dt);
  if (controls.handbrake) vLong -= vLong * 0.6 * dt;

  // Steering authority grows with speed then fades slightly at top speed.
  car.steer += (controls.steer - car.steer) * Math.min(1, dt * 10);
  const sp = Math.abs(vLong);
  const authority = Math.min(1, sp / 8) * (1 - 0.35 * Math.min(1, sp / s.maxSpeed));
  const dir = vLong >= 0 ? 1 : -1;
  car.heading += car.steer * s.turn * authority * dir * (controls.handbrake ? 1.35 : 1) * dt;

  const nfx = Math.cos(car.heading), nfz = Math.sin(car.heading);
  car.vx = nfx * vLong - nfz * vLat;
  car.vz = nfz * vLong + nfx * vLat;
  car.x += car.vx * dt;
  car.z += car.vz * dt;
  car.speed = Math.hypot(car.vx, car.vz);
  car.slip = Math.abs(vLat);
}

// Push a car out of axis-aligned solids. Returns impact speed (0 if none).
export function collideSolids(car, solids) {
  const r = car.spec.radius;
  let impact = 0;
  for (const b of solids) {
    if (car.x < b.x0 - r || car.x > b.x1 + r || car.z < b.z0 - r || car.z > b.z1 + r) continue;
    const cx = Math.max(b.x0, Math.min(car.x, b.x1));
    const cz = Math.max(b.z0, Math.min(car.z, b.z1));
    let dx = car.x - cx, dz = car.z - cz;
    let d = Math.hypot(dx, dz);
    if (d === 0) {
      // Centre inside the box: push out along the shallowest axis.
      const pen = [car.x - b.x0, b.x1 - car.x, car.z - b.z0, b.z1 - car.z];
      const m = pen.indexOf(Math.min(...pen));
      dx = [-1, 1, 0, 0][m]; dz = [0, 0, -1, 1][m]; d = 0;
      const push = pen[m] + r;
      car.x += dx * push; car.z += dz * push;
    } else if (d < r) {
      dx /= d; dz /= d;
      car.x += dx * (r - d); car.z += dz * (r - d);
    } else continue;
    const vn = car.vx * dx + car.vz * dz;
    if (vn < 0) {
      impact = Math.max(impact, -vn);
      car.vx -= 1.4 * vn * dx;
      car.vz -= 1.4 * vn * dz;
      car.vx *= 0.82; car.vz *= 0.82;
    }
  }
  return impact;
}

// Simple equal-mass circle collision between two cars. Returns impact speed.
export function collideCars(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const rr = a.spec.radius + b.spec.radius;
  const d2 = dx * dx + dz * dz;
  if (d2 >= rr * rr || d2 === 0) return 0;
  const d = Math.sqrt(d2);
  const nx = dx / d, nz = dz / d;
  const pen = (rr - d) / 2;
  a.x -= nx * pen; a.z -= nz * pen;
  b.x += nx * pen; b.z += nz * pen;
  const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (rv >= 0) return 0;
  const j = -rv * 0.9;
  a.vx -= j * nx; a.vz -= j * nz;
  b.vx += j * nx; b.vz += j * nz;
  return -rv;
}

export function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
