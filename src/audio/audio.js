// All sound is synthesised live with WebAudio: engine, siren, effects and a
// synthwave loop whose layers follow the heat level. No audio files to license.
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
const PROG = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
const BPM = 98;

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.heat = 1;
  }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.init(new AC());
    this.step = 0;
    this.nextT = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 25);
  }
  init(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    // Engine.
    this.engOsc = ctx.createOscillator(); this.engOsc.type = 'sawtooth';
    this.engOsc2 = ctx.createOscillator(); this.engOsc2.type = 'square';
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 400;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    this.engOsc.connect(this.engFilter); this.engOsc2.connect(this.engFilter);
    this.engFilter.connect(this.engGain).connect(this.master);
    this.engOsc.start(); this.engOsc2.start();

    // Siren.
    this.sirOsc = ctx.createOscillator(); this.sirOsc.type = 'triangle';
    this.sirGain = ctx.createGain(); this.sirGain.gain.value = 0;
    this.sirOsc.connect(this.sirGain).connect(this.master);
    this.sirOsc.start();

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    this.musicGain = ctx.createGain(); this.musicGain.gain.value = 0.32;
    this.musicGain.connect(this.master);
  }

  // Render the soundtrack of a recorded run offline (used by the trailer recorder).
  // track: [{t, speed, throttle, cop, heat, run}] sampled over time; events: [{t, type}]
  async renderOffline(duration, track, events, sampleRate = 44100) {
    const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
    this.init(ctx);
    const spb = 60 / BPM / 4;
    let k = 0;
    for (let t = 0.05, step = 0; t < duration; t += spb, step = (step + 1) % 64) {
      while (k < track.length - 1 && track[k + 1].t <= t) k++;
      this.heat = track[k]?.heat ?? 1;
      this.playStep(step, t, spb);
    }
    for (const s of track) this.applyTrack(s, s.t);
    for (const e of events) this.sfx(e.type, e.t);
    const buf = await ctx.startRendering();
    return encodeWav(buf);
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
  }
  update(sim, throttle) {
    if (!this.ctx) return;
    this.applyTrack({ speed: sim.player.speed, throttle, cop: sim.nearestCop ?? Infinity, run: sim.state === 'run' }, this.ctx.currentTime);
    this.heat = sim.heat;
  }
  applyTrack(s, t) {
    this.engOsc.frequency.setTargetAtTime(38 + s.speed * 2.6, t, 0.05);
    this.engOsc2.frequency.setTargetAtTime(19 + s.speed * 1.3, t, 0.05);
    this.engFilter.frequency.setTargetAtTime(300 + Math.abs(s.throttle) * 900 + s.speed * 20, t, 0.05);
    this.engGain.gain.setTargetAtTime(s.run ? 0.06 + Math.abs(s.throttle) * 0.07 : 0, t, 0.1);
    const sv = s.run ? Math.max(0, Math.min(0.09, 6 / Math.max(s.cop, 1) * 0.12)) : 0;
    this.sirGain.gain.setTargetAtTime(sv, t, 0.1);
    this.sirOsc.frequency.setValueAtTime(Math.floor(t * 2.2) % 2 ? 690 : 930, t);
  }
  schedule() {
    const ctx = this.ctx;
    const spb = 60 / BPM / 4; // sixteenth notes
    while (this.nextT < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextT, spb);
      this.nextT += spb;
      this.step = (this.step + 1) % 64;
    }
  }
  playStep(step, t, spb) {
    const chord = PROG[Math.floor(step / 16)];
    const s16 = step % 16;
    if (s16 % 2 === 0) this.tone(NOTE(chord[0] - 24 + (s16 % 8 === 6 ? 12 : 0)), t, spb * 1.8, 'sawtooth', 0.16, 500);
    if (this.heat >= 2) this.tone(NOTE(chord[s16 % 3] + 12 + (s16 > 7 ? 12 : 0)), t, spb * 0.9, 'square', 0.05, 2400);
    if (s16 % 4 === 0) this.kick(t);
    if (this.heat >= 3 && s16 % 2 === 1) this.hat(t);
    if (this.heat >= 4 && (s16 === 4 || s16 === 12)) this.snare(t);
    if (s16 === 0) for (const n of chord) this.tone(NOTE(n), t, spb * 15, 'triangle', 0.035, 1800);
  }
  tone(f, t, len, type, vol, cut, dest = this.musicGain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = cut;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(flt).connect(g).connect(dest);
    o.start(t); o.stop(t + len + 0.05);
  }
  kick(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g).connect(this.musicGain); o.start(t); o.stop(t + 0.3);
  }
  noise(t, len, vol, f, type = 'highpass', dest = this.musicGain) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(flt).connect(g).connect(dest); s.start(t); s.stop(t + len + 0.02);
  }
  hat(t) { this.noise(t, 0.05, 0.08, 7000); }
  snare(t) { this.noise(t, 0.18, 0.18, 1500, 'bandpass'); }
  sfx(type, at = null) {
    if (!this.ctx || !type) return;
    const t = at ?? this.ctx.currentTime;
    const m = this.master;
    if (type === 'crash') this.noise(t, 0.35, 0.5, 900, 'lowpass', m);
    if (type === 'bag') [76, 81, 88].forEach((n, i) => this.tone(NOTE(n), t + i * 0.06, 0.18, 'square', 0.08, 5000, m));
    if (type === 'roadblock') { this.tone(NOTE(45), t, 0.6, 'sawtooth', 0.2, 900, m); this.tone(NOTE(46), t, 0.6, 'sawtooth', 0.2, 900, m); }
    if (type === 'surprise') this.tone(NOTE(84), t, 0.12, 'triangle', 0.08, 6000, m);
    if (type === 'spikes') this.noise(t, 0.6, 0.35, 3000, 'bandpass', m);
    if (type === 'busted') [57, 53, 50].forEach((n, i) => this.tone(NOTE(n), t + i * 0.22, 0.4, 'sawtooth', 0.15, 1200, m));
    if (type === 'escaped') [69, 72, 76, 81].forEach((n, i) => this.tone(NOTE(n), t + i * 0.1, 0.5, 'triangle', 0.14, 4000, m));
  }
}

function encodeWav(buf) {
  const ch = buf.numberOfChannels, n = buf.length, rate = buf.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o, str) => { for (let i = 0; i < str.length; i++) out.setUint8(o + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { out.setInt16(o, Math.max(-1, Math.min(1, data[c][i])) * 32767, true); o += 2; }
  return new Uint8Array(out.buffer);
}
