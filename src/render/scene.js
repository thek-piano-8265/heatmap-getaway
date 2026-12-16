// three.js view of the simulation. Reads sim state every frame; never mutates it.
import * as THREE from 'three';
import { makeRng } from '../core/rng.js';
import { dirForToken, DIRS } from '../world/city.js';

const SKY_DUSK = { top: new THREE.Color('#2b1a5a'), mid: new THREE.Color('#ff6a5c'), low: new THREE.Color('#ffc36b') };
const SKY_NIGHT = { top: new THREE.Color('#05061a'), mid: new THREE.Color('#1d1240'), low: new THREE.Color('#4a1f5c') };
const BUILDING_COLORS = ['#f2a7c3', '#8fd3d0', '#f6e3c4', '#b9a4e6', '#ffd29d', '#9ec6f5', '#e9e1ff'].map((c) => new THREE.Color(c));
const TRAFFIC_COLORS = ['#f4f1e8', '#3fb6c9', '#f2c14e', '#7b8cde', '#e85d75', '#4fd1a5'];

export class View {
  constructor(canvas, city) {
    this.city = city;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#ff8a6a', 120, 420);
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.5, 1500);
    this.camPos = new THREE.Vector3(0, 60, 60);
    this.camLook = new THREE.Vector3();
    this.cars = new Map();
    this.time = 0;
    this.heatOverlay = false;
    this.xray = false;

    this.buildSky();
    this.buildLights();
    this.buildGround();
    this.buildRoads();
    this.buildBlocks();
    this.buildMarkers();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ world
  buildSky() {
    const geo = new THREE.SphereGeometry(900, 32, 16);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: SKY_DUSK.top.clone() }, mid: { value: SKY_DUSK.mid.clone() }, low: { value: SKY_DUSK.low.clone() }, sunDir: { value: new THREE.Vector3(0.9, 0.12, 0.2).normalize() }, night: { value: 0 } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 sunDir; uniform float night; varying vec3 vDir;
        void main(){ float h = vDir.y; vec3 c = h > 0.08 ? mix(mid, top, smoothstep(0.08, 0.6, h)) : mix(low, mid, smoothstep(-0.05, 0.08, h));
        float s = max(dot(vDir, sunDir), 0.0); c += vec3(1.0,0.55,0.3) * pow(s, 400.0) * 3.0 * (1.0 - night) + vec3(1.0,0.4,0.3) * pow(s, 8.0) * 0.25 * (1.0 - night);
        float star = step(0.9975, fract(sin(dot(floor(vDir.xz*400.0), vec2(12.9898,78.233)))*43758.5453)) * smoothstep(0.15, 0.5, h) * night;
        gl_FragColor = vec4(c + star, 1.0); }`,
    });
    this.scene.add(new THREE.Mesh(geo, this.skyMat));
  }

  buildLights() {
    this.hemi = new THREE.HemisphereLight('#ffd7c2', '#3a2a4a', 1.2);
    this.sun = new THREE.DirectionalLight('#ffb38a', 2.2);
    this.sun.position.set(300, 80, 60);
    this.scene.add(this.hemi, this.sun);
    this.headlight = new THREE.SpotLight('#fff2d6', 0, 70, 0.55, 0.5, 1.2);
    this.scene.add(this.headlight, this.headlight.target);
  }

  buildGround() {
    const ext = this.city.extent;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshLambertMaterial({ color: '#4a3a4f' }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    this.scene.add(ground);
    const sand = new THREE.Mesh(new THREE.PlaneGeometry(60, ext * 2 + 200), new THREE.MeshLambertMaterial({ color: '#e8c79a' }));
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(ext + 30, 0, 0);
    this.scene.add(sand);
    this.seaMat = new THREE.MeshPhongMaterial({ color: '#1f6f9a', emissive: '#0a2a44', shininess: 90, specular: '#ffb38a' });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(1200, 2400), this.seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(ext + 60 + 600, 0.02, 0);
    this.scene.add(sea);
  }

  buildRoads() {
    const c = this.city;
    const w = c.roadWidth;
    const open = c.edges.filter((e) => e.open);
    const asphalt = new THREE.MeshLambertMaterial({ color: '#34303f' });
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const roads = new THREE.InstancedMesh(plane, asphalt, open.length + c.nodes.length);
    const m = new THREE.Matrix4();
    let k = 0;
    for (const e of open) {
      const a = c.nodes[e.a], b = c.nodes[e.b];
      const len = e.dir === 0 ? b.x - a.x : b.z - a.z;
      m.compose(new THREE.Vector3((a.x + b.x) / 2, 0.01, (a.z + b.z) / 2), new THREE.Quaternion(), new THREE.Vector3(e.dir === 0 ? len : w, 1, e.dir === 0 ? w : len));
      roads.setMatrixAt(k++, m);
    }
    for (const n of c.nodes) {
      m.compose(new THREE.Vector3(n.x, 0.012, n.z), new THREE.Quaternion(), new THREE.Vector3(w, 1, w));
      roads.setMatrixAt(k++, m);
    }
    this.scene.add(roads);

    // Centre-line dashes.
    const dashes = [];
    for (const e of open) {
      const a = c.nodes[e.a], b = c.nodes[e.b];
      for (let f = 0.2; f < 0.82; f += 0.1) dashes.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, h: e.dir === 0 });
    }
    const dashMesh = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({ color: '#f3d28b' }), dashes.length);
    dashes.forEach((d, i) => { m.compose(new THREE.Vector3(d.x, 0.03, d.z), new THREE.Quaternion(), new THREE.Vector3(d.h ? 3 : 0.35, 1, d.h ? 0.35 : 3)); dashMesh.setMatrixAt(i, m); });
    this.scene.add(dashMesh);

    // Heat overlay: one glowing strip per street, coloured by long-term usage.
    this.heatMesh = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }), c.edges.length);
    c.edges.forEach((e, i) => {
      const a = c.nodes[e.a], b = c.nodes[e.b];
      const len = e.dir === 0 ? b.x - a.x : b.z - a.z;
      m.compose(new THREE.Vector3((a.x + b.x) / 2, 0.06, (a.z + b.z) / 2), new THREE.Quaternion(), new THREE.Vector3(e.dir === 0 ? len : w * 0.6, 1, e.dir === 0 ? w * 0.6 : len));
      this.heatMesh.setMatrixAt(i, m);
      this.heatMesh.setColorAt(i, new THREE.Color(0, 0, 0));
    });
    this.heatMesh.visible = false;
    this.scene.add(this.heatMesh);
  }

  buildBlocks() {
    const c = this.city;
    const rng = makeRng(c.seed + ':buildings');
    const lots = [];
    const parks = [];
    const palms = [];
    for (const s of c.solids) {
      if (s.kind === 'gap') { parks.push(s); continue; }
      if (s.kind !== 'block') continue;
      const inset = 3;
      const x0 = s.x0 + inset, x1 = s.x1 - inset, z0 = s.z0 + inset, z1 = s.z1 - inset;
      const split = rng.int(1, 3);
      const wx = (x1 - x0) / split, wz = (z1 - z0) / 2;
      for (let i = 0; i < split; i++) for (let j = 0; j < 2; j++) {
        const pad = 1.2;
        const dist = Math.hypot((x0 + x1) / 2, (z0 + z1) / 2);
        const tall = dist < 120 ? rng.range(14, 34) : rng.range(8, 24);
        lots.push({ x: x0 + wx * (i + 0.5), z: z0 + wz * (j + 0.5), sx: wx - pad * 2, sz: wz - pad * 2, h: tall, col: rng.pick(BUILDING_COLORS) });
      }
      // Palms on the sidewalk corners.
      for (const [px, pz] of [[s.x0 + 1.4, s.z0 + 1.4], [s.x1 - 1.4, s.z1 - 1.4], [s.x0 + 1.4, s.z1 - 1.4], [s.x1 - 1.4, s.z0 + 1.4]]) if (rng.chance(0.6)) palms.push({ x: px, z: pz, h: rng.range(7, 11) });
    }
    // Skyline beyond the playable edge (north, south, west); the east side is the beach.
    const ext = c.extent;
    for (let k = -ext; k < ext; k += 16) {
      for (const [x, z] of [[k + 8, -ext - 14], [k + 8, ext + 14], [-ext - 14, k + 8]]) {
        lots.push({ x, z, sx: 13, sz: 13, h: rng.range(14, 40), col: rng.pick(BUILDING_COLORS) });
      }
    }
    for (let k = -ext; k < ext; k += 22) palms.push({ x: ext + 12, z: k + rng.range(0, 10), h: rng.range(8, 12) });
    for (const g of parks) for (let k = 0; k < 3; k++) palms.push({ x: rng.range(g.x0 + 2, g.x1 - 2), z: rng.range(g.z0 + 2, g.z1 - 2), h: rng.range(7, 12) });

    // Sidewalk slabs.
    const slabGeo = new THREE.BoxGeometry(1, 1, 1);
    const blocks = c.solids.filter((s) => s.kind === 'block' || s.kind === 'gap');
    const slab = new THREE.InstancedMesh(slabGeo, new THREE.MeshLambertMaterial({ color: '#b7a2a8' }), blocks.length);
    const m = new THREE.Matrix4();
    blocks.forEach((s, i) => {
      m.compose(new THREE.Vector3((s.x0 + s.x1) / 2, 0.25, (s.z0 + s.z1) / 2), new THREE.Quaternion(), new THREE.Vector3(s.x1 - s.x0, 0.5, s.z1 - s.z0));
      slab.setMatrixAt(i, m);
      if (s.kind === 'gap') slab.setColorAt(i, new THREE.Color('#5b9e6a'));
      else slab.setColorAt(i, new THREE.Color('#b7a2a8'));
    });
    this.scene.add(slab);

    // Buildings with a procedural window texture that lights up at night.
    const tex = windowTexture();
    this.buildingMat = new THREE.MeshLambertMaterial({ map: tex.map, emissiveMap: tex.glow, emissive: new THREE.Color('#ffd9a0'), emissiveIntensity: 0.05 });
    const bld = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.buildingMat, lots.length);
    lots.forEach((l, i) => {
      m.compose(new THREE.Vector3(l.x, l.h / 2 + 0.5, l.z), new THREE.Quaternion(), new THREE.Vector3(l.sx, l.h, l.sz));
      bld.setMatrixAt(i, m);
      bld.setColorAt(i, l.col);
    });
    this.scene.add(bld);

    // Neon roof trims.
    const neonCols = ['#ff4fa3', '#36f1cd', '#ffd23f', '#7a5cff'];
    this.neonMat = neonCols.map((col) => new THREE.MeshBasicMaterial({ color: col }));
    for (let n = 0; n < 4; n++) {
      const set = lots.filter((_, i) => i % 4 === n && lots[i].h > 20);
      const trim = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.neonMat[n], set.length);
      set.forEach((l, i) => { m.compose(new THREE.Vector3(l.x, l.h + 0.7, l.z), new THREE.Quaternion(), new THREE.Vector3(l.sx + 0.3, 0.35, l.sz + 0.3)); trim.setMatrixAt(i, m); });
      this.scene.add(trim);
    }

    // Palms.
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.4, 1, 6), new THREE.MeshLambertMaterial({ color: '#8a6a4a' }), palms.length);
    const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(3.2, 1.6, 7), new THREE.MeshLambertMaterial({ color: '#2f8f5a' }), palms.length);
    palms.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, p.h / 2, p.z), new THREE.Quaternion(), new THREE.Vector3(1, p.h, 1));
      trunk.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(p.x, p.h + 0.3, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, i, 0)), new THREE.Vector3(1, 1, 1));
      crown.setMatrixAt(i, m);
    });
    this.scene.add(trunk, crown);
  }

  buildMarkers() {
    // X-ray view: the dispatcher's look-ahead as glowing pillars, police plans as lines.
    this.pillars = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#ff2a4a', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide }), this.city.nodes.length);
    this.pillars.renderOrder = 10;
    this.planDots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: '#4f8bff', depthTest: false, transparent: true, opacity: 0.9 }), 600);
    this.planDots.renderOrder = 11;
    this.planDots.visible = false;
    this.scene.add(this.planDots);
    this.pillars.visible = false;
    this.scene.add(this.pillars);
    // Prediction arrows: four chevrons, re-used at the next intersection.
    const shape = new THREE.Shape();
    shape.moveTo(0, 2.2); shape.lineTo(2.4, -1.4); shape.lineTo(0.9, -1.4); shape.lineTo(0, 0.2); shape.lineTo(-0.9, -1.4); shape.lineTo(-2.4, -1.4); shape.closePath();
    const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    this.arrows = [0, 1, 2, 3].map(() => {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ff2a4a', transparent: true, opacity: 0, depthWrite: false }));
      mesh.position.y = 0.15;
      this.scene.add(mesh);
      return mesh;
    });

    // Safehouses.
    this.safeMeshes = this.city.safehouses.map((s) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(7, 0.5, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#3cffb0' }));
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 6.5, 60, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#3cffb0', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
      beam.position.y = 30;
      ring.position.y = 0.3;
      g.add(ring, beam);
      g.position.set(s.x, 0, s.z);
      this.scene.add(g);
      return { g, ring, beam };
    });

    this.bagGeo = new THREE.BoxGeometry(1.6, 1.6, 1.6);
    this.bagMat = new THREE.MeshLambertMaterial({ color: '#4dff88', emissive: '#1d8a45' });
    this.bagMeshes = [];
    this.roadblockMeshes = new Map();
  }

  // ------------------------------------------------------------------ cars
  carMesh(car, kind) {
    const g = new THREE.Group();
    const bodyCol = kind === 'player' ? '#ff3d9a' : kind === 'police' ? '#f4f4f8' : TRAFFIC_COLORS[car.color ?? 0];
    const body = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.1, 2.2), new THREE.MeshLambertMaterial({ color: bodyCol }));
    body.position.y = 0.85;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 1.9), new THREE.MeshLambertMaterial({ color: kind === 'police' ? '#15151d' : '#241c33' }));
    cabin.position.set(-0.3, 1.75, 0);
    g.add(body, cabin);
    const head = new THREE.MeshBasicMaterial({ color: '#fff6d8' });
    const tail = new THREE.MeshBasicMaterial({ color: '#ff2440' });
    for (const s of [-0.7, 0.7]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.3, 0.5), head); h.position.set(2.33, 0.95, s); g.add(h);
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.3, 0.5), tail); t.position.set(-2.33, 0.95, s); g.add(t);
    }
    if (kind === 'police') {
      const doors = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.6, 2.25), new THREE.MeshLambertMaterial({ color: '#15151d' }));
      doors.position.set(0, 0.8, 0); g.add(doors);
      g.userData.red = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.8), new THREE.MeshBasicMaterial({ color: '#ff1030' }));
      g.userData.blue = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.8), new THREE.MeshBasicMaterial({ color: '#2050ff' }));
      g.userData.red.position.set(-0.3, 2.3, -0.45); g.userData.blue.position.set(-0.3, 2.3, 0.45);
      g.add(g.userData.red, g.userData.blue);
    }
    if (kind === 'player') {
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff3d9a', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.position.y = 0.08; g.add(glow);
    }
    this.scene.add(g);
    return g;
  }

  syncCar(key, car, kind) {
    let g = this.cars.get(key);
    if (!g) { g = this.carMesh(car, kind); this.cars.set(key, g); }
    g.position.set(car.x, 0, car.z);
    g.rotation.y = -car.heading;
    g.visible = true;
    if (kind === 'police') {
      const on = Math.floor(this.time * 8) % 2 === 0;
      g.userData.red.visible = on; g.userData.blue.visible = !on;
    }
    return g;
  }

  // ------------------------------------------------------------------ frame
  render(sim, dt, { profileHeat = null, focus = null } = {}) {
    this.time += dt;
    const night = Math.min(1, sim.t / 150);
    this.setTimeOfDay(night);

    for (const g of this.cars.values()) g.visible = false;
    this.syncCar('player', sim.player, 'player');
    sim.police.forEach((c, i) => this.syncCar('police' + i, c.car, 'police'));
    sim.traffic.forEach((t, i) => this.syncCar('traffic' + i, t.car, 'traffic'));

    this.updateArrows(sim);
    this.updateSafehouses(sim);
    this.updateBags(sim);
    this.updateRoadblocks(sim);
    this.updateXray(sim);
    if (this.heatOverlay && profileHeat) this.updateHeat(profileHeat);
    this.heatMesh.visible = this.heatOverlay;

    // Chase camera, pulls back with speed.
    const p = focus || sim.player;
    const fx = Math.cos(p.heading), fz = Math.sin(p.heading);
    const xr = this.xray && sim.state === 'run' ? 1.9 : 1;
    const back = (22 + p.speed * 0.26) * (xr > 1 ? 1.3 : 1), up = (36 + p.speed * 0.3) * xr;
    // Optional capture rig (trailer recording only): window.__cam = { back, up, ahead } overrides the chase camera.
    const rig = (typeof window !== 'undefined' && window.__cam) || null;
    const desired = rig ? new THREE.Vector3(p.x - fx * rig.back, rig.up, p.z - fz * rig.back)
                        : new THREE.Vector3(p.x - fx * back, up, p.z - fz * back);
    this.camPos.lerp(desired, 1 - Math.exp(-dt * (rig && rig.snap ? 30 : 3)));
    const ahead = rig ? rig.ahead : (xr > 1 ? 28 : 10);
    this.camLook.lerp(new THREE.Vector3(p.x + fx * ahead, 0, p.z + fz * ahead), 1 - Math.exp(-dt * 5));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.headlight.intensity = night * 120;
    this.headlight.position.set(sim.player.x + fx * 2, 2, sim.player.z + fz * 2);
    this.headlight.target.position.set(sim.player.x + fx * 30, 0, sim.player.z + fz * 30);
    this.seaMat.emissiveIntensity = 0.6 + Math.sin(this.time * 0.8) * 0.1;
    this.renderer.render(this.scene, this.camera);
  }

  setTimeOfDay(night) {
    for (const k of ['top', 'mid', 'low']) this.skyMat.uniforms[k].value.copy(SKY_DUSK[k]).lerp(SKY_NIGHT[k], night);
    this.skyMat.uniforms.night.value = night;
    this.scene.fog.color.copy(SKY_DUSK.mid).lerp(SKY_NIGHT.mid, night);
    this.sun.intensity = 2.2 * (1 - night) + 0.15;
    this.hemi.intensity = 1.2 * (1 - night) + 0.45;
    this.buildingMat.emissiveIntensity = 0.05 + night * 0.9;
  }

  updateArrows(sim) {
    const up = sim.upcoming;
    for (const a of this.arrows) a.material.opacity = 0;
    if (!up || sim.state !== 'run') return;
    const n = this.city.nodes[up.node];
    let i = 0;
    for (const [tok, p] of Object.entries(up.dist)) {
      const d = dirForToken(up.inDir, tok);
      const a = this.arrows[i++];
      const off = tok === 'U' ? 0 : 4.5;
      a.position.set(n.x + DIRS[d].dx * off, 0.15, n.z + DIRS[d].dz * off);
      a.rotation.y = Math.atan2(-DIRS[d].dx, -DIRS[d].dz);
      a.scale.setScalar(0.6 + p * 0.9);
      a.material.opacity = Math.min(0.95, 0.08 + p * 1.1);
    }
  }

  updateSafehouses(sim) {
    this.city.safehouses.forEach((s, i) => {
      const m = this.safeMeshes[i];
      const col = s.open ? '#3cffb0' : '#ff3355';
      m.ring.material.color.set(col);
      m.beam.material.color.set(col);
      m.beam.material.opacity = 0.1 + 0.05 * Math.sin(this.time * 3 + i);
    });
  }

  updateBags(sim) {
    while (this.bagMeshes.length < sim.bags.length) {
      const b = new THREE.Mesh(this.bagGeo, this.bagMat);
      this.scene.add(b);
      this.bagMeshes.push(b);
    }
    this.bagMeshes.forEach((m, i) => {
      const g = sim.bags[i];
      m.visible = !!g && g.alive;
      if (!m.visible) return;
      m.position.set(g.x, 1.6 + Math.sin(this.time * 3 + i) * 0.4, g.z);
      m.rotation.y = this.time * 2 + i;
    });
  }

  updateRoadblocks(sim) {
    for (const r of sim.roadblocks) {
      let g = this.roadblockMeshes.get(r);
      if (!g) {
        g = new THREE.Group();
        const w = this.city.roadWidth;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 1.4, 0.8), new THREE.MeshLambertMaterial({ color: '#ffcc22', emissive: '#553300' }));
        bar.position.y = 0.9;
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, 0.35, 0.85), new THREE.MeshBasicMaterial({ color: '#ff2a4a' }));
        stripe.position.y = 1.1;
        const spikes = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.12, 0.7), new THREE.MeshBasicMaterial({ color: '#cfd3e0' }));
        spikes.position.y = 0.08;
        g.add(bar, stripe);
        g.userData.spikes = spikes;
        this.scene.add(spikes);
        g.rotation.y = r.horiz ? Math.PI / 2 : 0;
        spikes.rotation.y = g.rotation.y;
        spikes.position.set(r.sx, 0.08, r.sz);
        g.position.set(r.x, 0, r.z);
        this.scene.add(g);
        this.roadblockMeshes.set(r, g);
      }
      g.visible = r.active;
      g.userData.spikes.visible = r.active;
      g.scale.y = Math.max(0.01, r.rise);
    }
  }

  updateXray(sim) {
    const on = this.xray && sim.state === 'run';
    this.pillars.visible = on;
    this.planDots.visible = false;
    if (!on) return;
    const m = new THREE.Matrix4();
    const mass = sim.upcoming?.future?.nodeMass || new Map();
    this.city.nodes.forEach((n, i) => {
      const v = mass.get(n.id) || 0;
      const r = v > 0.01 ? 3 + v * 6 : 0.001;
      m.compose(new THREE.Vector3(n.x, v * 70, n.z), new THREE.Quaternion(), new THREE.Vector3(r, Math.max(0.001, v * 140), r));
      this.pillars.setMatrixAt(i, m);
    });
    this.pillars.instanceMatrix.needsUpdate = true;
    // Each cruiser's plan as a dotted trail: blue = intercepting, red = chasing.
    let k = 0;
    const col = new THREE.Color();
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(1.1, 1.1, 1.1);
    for (const cop of sim.police) {
      const pts = [[cop.car.x, cop.car.z]];
      if (cop.mode === 'chase') pts.push([sim.player.x, sim.player.z]);
      else for (const id of cop.driver.path.slice(cop.driver.k)) pts.push([this.city.nodes[id].x, this.city.nodes[id].z]);
      col.set(cop.mode === 'chase' ? '#ff4060' : '#4f8bff');
      for (let j = 1; j < pts.length && k < 600; j++) {
        const [ax, az] = pts[j - 1], [bx, bz] = pts[j];
        const len = Math.hypot(bx - ax, bz - az);
        for (let d = 0; d < len && k < 600; d += 5) {
          m.compose(new THREE.Vector3(ax + (bx - ax) * d / len, 2, az + (bz - az) * d / len), q, sc);
          this.planDots.setMatrixAt(k, m);
          this.planDots.setColorAt(k, col);
          k++;
        }
      }
    }
    this.planDots.count = k;
    this.planDots.instanceMatrix.needsUpdate = true;
    if (this.planDots.instanceColor) this.planDots.instanceColor.needsUpdate = true;
    this.planDots.visible = k > 0;
  }

  updateHeat(heatmap) {
    const mx = heatmap.max();
    const col = new THREE.Color();
    this.city.edges.forEach((e, i) => {
      const v = e.open ? heatmap.value(e.id) / mx : 0;
      col.setRGB(v * 1.0, v * 0.25, v * 0.15);
      this.heatMesh.setColorAt(i, col);
    });
    this.heatMesh.instanceColor.needsUpdate = true;
  }
}

function windowTexture() {
  const W = 64, H = 128;
  const make = (glow) => {
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = glow ? '#000' : '#fff';
    g.fillRect(0, 0, W, H);
    const rng = makeRng('windows');
    for (let y = 6; y < H - 4; y += 12) for (let x = 5; x < W - 4; x += 11) {
      const lit = rng.chance(0.55);
      g.fillStyle = glow ? (lit ? '#ffffff' : '#000') : (lit ? '#fff3d6' : '#cfc6d6');
      g.fillRect(x, y, 6, 7);
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = glow ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    return t;
  };
  return { map: make(false), glow: make(true) };
}
