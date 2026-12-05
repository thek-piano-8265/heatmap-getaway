// Keyboard + gamepad, merged into one analog control state.
export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    this.steerSmooth = 0;
    this.padPrev = [];
  }
  // One-shot presses since the last call (keyboard codes or 'Pad0'.. for buttons).
  takePressed() {
    const p = new Set(this.pressed);
    this.pressed.clear();
    const pad = this.pad();
    if (pad) {
      pad.buttons.forEach((b, i) => {
        if (b.pressed && !this.padPrev[i]) p.add('Pad' + i);
        this.padPrev[i] = b.pressed;
      });
    }
    return p;
  }
  pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }
  controls(dt) {
    const k = this.keys;
    let throttle = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let steerTarget = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let handbrake = k.has('Space');
    const pad = this.pad();
    if (pad) {
      const ax = pad.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steerTarget = Math.sign(ax) * Math.pow(Math.abs(ax), 1.4);
      const rt = pad.buttons[7]?.value || 0, lt = pad.buttons[6]?.value || 0;
      if (rt > 0.05 || lt > 0.05) throttle = rt - lt;
      handbrake = handbrake || !!pad.buttons[0]?.pressed;
    }
    // Keyboard steering ramps so digital input still feels analog.
    const rate = steerTarget === 0 ? 9 : 5;
    this.steerSmooth += (steerTarget - this.steerSmooth) * Math.min(1, dt * rate);
    return { throttle, steer: this.steerSmooth, handbrake };
  }
}
