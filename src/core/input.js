// Unified input: keyboard, gamepad and touch (virtual stick + buttons).
export class Input {
  constructor(dom) {
    this.keys = new Set();
    this.move = { x: 0, y: 0 };
    this.pressed = { jump: false, interact: false, cast: false, pause: false };
    this.held = { jump: false, walk: false };
    this._prev = { jump: false, interact: false, cast: false, pause: false };
    this._queue = { jump: false, interact: false, cast: false, pause: false };
    this.touch = { x: 0, y: 0, jump: false, interact: false, cast: false, active: false };
    this.lastDevice = 'keyboard';
    this.any = false;
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code); this.lastDevice = 'keyboard'; this.any = true;
      if (e.code === 'Space') this._queue.jump = true;
      if (e.code === 'KeyE' || e.code === 'Enter') this._queue.interact = true;
      if (e.code === 'KeyF' || e.code === 'KeyQ') this._queue.cast = true;
      if (e.code === 'Escape' || e.code === 'KeyP') this._queue.pause = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    if (dom) dom.addEventListener('mousedown', (e) => { if (e.button === 0) { this._queue.cast = true; this.any = true; } });
  }
  queue(name) { this._queue[name] = true; this.any = true; }
  update() {
    const k = this.keys;
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let jumpHeld = k.has('Space'), walk = k.has('ShiftLeft') || k.has('ShiftRight');
    const now = { jump: false, interact: false, cast: false, pause: false };
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
      if (Math.hypot(ax, ay) > 0.2) { x = ax; y = -ay; this.lastDevice = 'gamepad'; }
      if (b(14)) x = -1; if (b(15)) x = 1; if (b(12)) y = 1; if (b(13)) y = -1;
      if (b(0)) { now.jump = true; jumpHeld = true; this.lastDevice = 'gamepad'; }
      if (b(2)) now.interact = true;
      if (b(1) || b(3) || b(7)) now.cast = true;
      if (b(9)) now.pause = true;
      if (b(0) || b(2) || b(1) || b(3) || b(9)) this.any = true;
      break;
    }
    const t = this.touch;
    if (t.active) { x = t.x; y = t.y; this.lastDevice = 'touch'; }
    if (t.jump) { now.jump = true; jumpHeld = true; }
    if (t.interact) now.interact = true;
    if (t.cast) now.cast = true;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    this.move.x = x; this.move.y = y;
    for (const n of ['jump', 'interact', 'cast', 'pause']) {
      this.pressed[n] = this._queue[n] || (now[n] && !this._prev[n]);
      this._queue[n] = false; this._prev[n] = now[n];
    }
    this.held.jump = jumpHeld; this.held.walk = walk;
  }
}
