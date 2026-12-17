// Interface layer: loading and title screens, the light-touch HUD (wisps, prompts,
// hints, area cards), cinematic letterbox, pause / settings, touch controls and the ending.

const EMBLEM = `<svg viewBox="0 0 120 120" class="emblem" aria-hidden="true"><defs><radialGradient id="eg" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff6d8"/><stop offset=".5" stop-color="#f0c877"/><stop offset="1" stop-color="#f0c877" stop-opacity="0"/></radialGradient></defs>
<circle cx="60" cy="60" r="34" fill="url(#eg)" opacity=".55"/><g fill="none" stroke="#f3d9a0" stroke-width="1.4" stroke-linecap="round"><circle cx="60" cy="60" r="44" opacity=".5"/><circle cx="60" cy="60" r="50" stroke-dasharray="1 7" opacity=".7"/>
<path d="M60 22 L74 60 L60 98 L46 60 Z" fill="rgba(255,236,190,.16)"/><path d="M60 22 L60 98 M46 60 L74 60 M60 22 L52 60 L60 98 M60 22 L68 60 L60 98" opacity=".7"/>
<path d="M22 60 q8 -3 14 0 M84 60 q6 -3 14 0 M60 8 v6 M60 106 v6" opacity=".8"/></g></svg>`;
const K = (...k) => k.map((x) => `<kbd>${x}</kbd>`).join('');
const HINTS = {
  move: { keyboard: `${K('A', 'D')} walk &nbsp;·&nbsp; ${K('W', 'S')} step into the picture &nbsp;·&nbsp; ${K('Space')} jump`, gamepad: `${K('L')} move &nbsp;·&nbsp; ${K('A')} jump`, touch: `Drag on the left to walk &nbsp;·&nbsp; ${K('⤒')} to jump` },
  cast: { keyboard: `${K('F')} or click — cast your light to wake what sleeps`, gamepad: `${K('B')} — cast your light to wake what sleeps`, touch: `${K('✦')} — cast your light to wake what sleeps` },
  balance: { keyboard: `Narrow footing. Hold ${K('Shift')} to tread slowly`, gamepad: `Narrow footing. Tilt gently to tread slowly`, touch: `Narrow footing. Drag gently to tread slowly` },
  climb: { keyboard: `Walk into the vines to climb &nbsp;·&nbsp; ${K('W', 'S')} up and down &nbsp;·&nbsp; ${K('Space')} leap away`, gamepad: `Push into the vines to climb &nbsp;·&nbsp; ${K('A')} leap away`, touch: `Push into the vines to climb &nbsp;·&nbsp; ${K('⤒')} leap away` },
  push: { keyboard: `Lean into the rune stone to push it along its groove`, gamepad: `Lean into the rune stone to push it along its groove`, touch: `Lean into the rune stone to push it along its groove` },
  interact: { keyboard: `${K('E')} — use what you find`, gamepad: `${K('X')} — use what you find`, touch: `${K('◆')} — use what you find` },
};
const AREAS = [
  { id: 'forest', test: (p) => p.x < 150, title: 'The Emerald Forest', sub: 'where the old lanterns sleep' },
  { id: 'castle', test: (p) => p.x > 158 && p.x < 232 && p.y > 0, title: 'The Forgotten Castle', sub: 'halls of dust and coloured light' },
  { id: 'cave', test: (p) => p.x > 240 && p.y < -6, title: 'The Crystal Caverns', sub: 'the singing heart of the mountain' },
];
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const store = { get(k, d) { try { return localStorage.getItem('er.' + k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('er.' + k, v); } catch { /* storage unavailable */ } } };

export class UI {
  constructor(root) {
    this.root = root; this.game = null; this.paused = false; this.area = null; this.hintT = 0; this.toastT = 0; this.areaT = 0; this.seen = {}; this.device = 'keyboard';
    root.innerHTML = '';
    this.bars = [el('div', 'bar top'), el('div', 'bar bottom')]; root.append(...this.bars);
    this.hud = el('div', 'hud'); root.append(this.hud);
    this.wispEl = el('div', 'wisps', `<span class="mote"></span><span class="n">0</span><span class="of">/ 0</span>`); this.hud.append(this.wispEl);
    this.areaEl = el('div', 'area', `<div class="rule"></div><h2></h2><p></p>`); this.hud.append(this.areaEl);
    this.toastEl = el('div', 'toast'); this.hud.append(this.toastEl);
    this.hintEl = el('div', 'hint'); this.hud.append(this.hintEl);
    this.promptEl = el('div', 'prompt'); this.hud.append(this.promptEl);
    this.pauseBtn = el('button', 'pausebtn', '<span></span><span></span>'); this.pauseBtn.setAttribute('aria-label', 'Pause'); this.pauseBtn.onclick = () => this.togglePause(); this.hud.append(this.pauseBtn);
    this.loadEl = el('div', 'screen loading', `${EMBLEM}<h1>Enchanted Realms</h1><div class="track"><i></i></div><p class="label">Gathering light…</p>`); root.append(this.loadEl);
  }
  attach(game) { this.game = game; this.device = game.input.lastDevice; this._touch(); }

  // ------------------------------------------------------------ screens
  loading(label, k) { this.loadEl.querySelector('i').style.width = `${Math.round(k * 100)}%`; this.loadEl.querySelector('.label').textContent = `${label}…`; }
  showTitle(onBegin) {
    this.loadEl.classList.add('out'); setTimeout(() => this.loadEl.remove(), 1600);
    const t = this.titleEl = el('div', 'screen title', `<div class="veil"></div><div class="inner">${EMBLEM}<p class="over">a storybook wander in three realms</p><h1>Enchanted Realms</h1><div class="orn"><span></span><b>✦</b><span></span></div>
      <button class="begin">Begin the journey</button><p class="keys">${K('A', 'D')} walk · ${K('W', 'S')} depth · ${K('Space')} jump · ${K('E')} use · ${K('F')} cast light<br><span>keyboard, gamepad or touch · best with sound</span></p></div>`);
    this.root.append(t); this.hud.classList.add('hidden');
    requestAnimationFrame(() => t.classList.add('in'));
    const go = () => { if (this._begun) return; this._begun = true; t.classList.add('out'); setTimeout(() => t.remove(), 2200); this.hud.classList.remove('hidden'); onBegin(); };
    t.querySelector('.begin').onclick = go;
    this._titleKey = (e) => { if (e.code === 'Enter' || e.code === 'Space') { go(); window.removeEventListener('keydown', this._titleKey); } };
    window.addEventListener('keydown', this._titleKey);
    this._titleGo = go;
  }
  ending(n, total, onStay) {
    const all = n >= total;
    const e = el('div', 'screen ending', `<div class="inner">${EMBLEM}<p class="over">the Heartstone wakes</p><h1>The realms remember the light</h1><div class="orn"><span></span><b>✦</b><span></span></div>
      <p class="tale">Lantern by lantern, stone by singing stone, the old light has found its way home.<br>${all ? 'Every wandering wisp travels with you.' : `You gathered <em>${n}</em> of <em>${total}</em> wandering wisps. The rest still drift, waiting.`}</p>
      <div class="row"><button class="stay">Keep wandering</button><button class="again ghost">Begin anew</button></div><p class="keys"><span>Thank you for wandering.</span></p></div>`);
    this.root.append(e); requestAnimationFrame(() => e.classList.add('in'));
    e.querySelector('.stay').onclick = () => { e.classList.remove('in'); e.classList.add('out'); setTimeout(() => e.remove(), 1800); onStay(); };
    e.querySelector('.again').onclick = () => location.reload();
  }

  // ------------------------------------------------------------ HUD
  cine(on) { this.bars.forEach((b) => b.classList.toggle('on', on)); this.hud.classList.toggle('cine', on); }
  prompt(text) { this._prompt = text; this._renderPrompt(); }
  _renderPrompt() { const t = this._prompt; if (!t) { this.promptEl.classList.remove('on'); return; } const key = { keyboard: 'E', gamepad: 'X', touch: '◆' }[this.device]; this.promptEl.innerHTML = `${K(key)}<span>${t}</span>`; this.promptEl.classList.add('on'); }
  toast(text) { if (!text) return; this.toastEl.textContent = text; this.toastEl.classList.remove('on'); void this.toastEl.offsetWidth; this.toastEl.classList.add('on'); this.toastT = 4.6; }
  hint(kind, force) { if (!HINTS[kind] || (this.seen[kind] && !force)) return; this.seen[kind] = true; this._hint = kind; this.hintEl.innerHTML = HINTS[kind][this.device] || HINTS[kind].keyboard; this.hintEl.classList.add('on'); this.hintT = 8; }
  wisps(n, total) { this.wispEl.querySelector('.n').textContent = n; this.wispEl.querySelector('.of').textContent = `/ ${total}`; this.wispEl.classList.add('on'); this.wispEl.classList.remove('pop'); void this.wispEl.offsetWidth; this.wispEl.classList.add('pop'); }
  showArea(a) { this.areaEl.querySelector('h2').textContent = a.title; this.areaEl.querySelector('p').textContent = a.sub; this.areaEl.classList.remove('on'); void this.areaEl.offsetWidth; this.areaEl.classList.add('on'); this.areaT = 6; }

  // ------------------------------------------------------------ pause & settings
  togglePause(force) {
    const g = this.game; if (!g || g.state !== 'play') return;
    this.paused = force ?? !this.paused; g.paused = this.paused;
    if (g.audio) g.audio.setPaused(this.paused);
    if (!this.paused) { if (this.pauseEl) { this.pauseEl.classList.remove('in'); const p = this.pauseEl; setTimeout(() => p.remove(), 400); this.pauseEl = null; } return; }
    const q = g.gfx.qualityName, a = g.audio, mv = a ? a.vol.music : 0.75, sv = a ? a.vol.sfx : 0.9;
    const p = this.pauseEl = el('div', 'screen pause', `<div class="inner"><p class="over">a moment's rest</p><h1>Paused</h1><div class="orn"><span></span><b>✦</b><span></span></div>
      <div class="set"><label>Picture</label><div class="seg">${['low', 'medium', 'high'].map((n) => `<button data-q="${n}" class="${n === q ? 'sel' : ''}">${n}</button>`).join('')}</div>
      <label>Music</label><input type="range" min="0" max="100" value="${Math.round(mv * 100)}" data-v="music">
      <label>Sound</label><input type="range" min="0" max="100" value="${Math.round(sv * 100)}" data-v="sfx"></div>
      <div class="row"><button class="resume">Return to the path</button><button class="ghost cp">Back to last waystone</button></div>
      <p class="keys">${K('A', 'D')} walk · ${K('W', 'S')} depth · ${K('Shift')} tread softly · ${K('Space')} jump<br>${K('E')} use · ${K('F')} or click: cast light · ${K('Esc')} pause</p></div>`);
    this.root.append(p); requestAnimationFrame(() => p.classList.add('in'));
    p.querySelector('.resume').onclick = () => this.togglePause(false);
    p.querySelector('.cp').onclick = () => { this.togglePause(false); g.pc.die(); };
    p.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => { g.setQuality(b.dataset.q); p.querySelectorAll('[data-q]').forEach((x) => x.classList.toggle('sel', x === b)); }));
    p.querySelectorAll('[data-v]').forEach((r) => (r.oninput = () => { const v = r.value / 100; if (g.audio) g.audio.setVolume(r.dataset.v, v); store.set('vol.' + r.dataset.v, v); }));
  }

  // ------------------------------------------------------------ touch controls
  _touch() {
    const g = this.game, t = g.input.touch;
    const pad = this.padEl = el('div', 'touch', `<div class="stick"><i></i></div><button data-b="cast" class="tb cast">✦</button><button data-b="interact" class="tb use">◆</button><button data-b="jump" class="tb jump">⤒</button>`);
    this.root.append(pad);
    const stick = pad.querySelector('.stick'), nub = stick.querySelector('i'); let id = null, ox = 0, oy = 0;
    const show = () => { if (!pad.classList.contains('on')) { pad.classList.add('on'); g.input.lastDevice = 'touch'; } };
    window.addEventListener('touchstart', (e) => {
      show();
      for (const c of e.changedTouches) {
        if (c.target.closest && c.target.closest('button, input, .screen')) continue;
        if (id === null && c.clientX < window.innerWidth * 0.5) { id = c.identifier; ox = c.clientX; oy = c.clientY; stick.style.left = `${ox}px`; stick.style.top = `${oy}px`; stick.classList.add('on'); t.active = true; t.x = t.y = 0; }
      }
    }, { passive: true });
    window.addEventListener('touchmove', (e) => { for (const c of e.changedTouches) if (c.identifier === id) { let dx = (c.clientX - ox) / 56, dy = (c.clientY - oy) / 56; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; } t.x = dx; t.y = -dy; nub.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`; } }, { passive: true });
    const end = (e) => { for (const c of e.changedTouches) if (c.identifier === id) { id = null; t.active = false; t.x = t.y = 0; stick.classList.remove('on'); nub.style.transform = ''; } };
    window.addEventListener('touchend', end); window.addEventListener('touchcancel', end);
    pad.querySelectorAll('.tb').forEach((b) => {
      const n = b.dataset.b;
      b.addEventListener('touchstart', (e) => { e.preventDefault(); t[n] = true; b.classList.add('down'); }, { passive: false });
      const up = (e) => { e.preventDefault(); t[n] = false; b.classList.remove('down'); };
      b.addEventListener('touchend', up); b.addEventListener('touchcancel', up);
    });
  }

  // ------------------------------------------------------------ per frame
  update(dt, game) {
    const d = game.input.lastDevice;
    if (d !== this.device) { this.device = d; this._renderPrompt(); if (this.hintT > 0 && this._hint) this.hintEl.innerHTML = HINTS[this._hint][d]; }
    if (this.hintT > 0) { this.hintT -= dt; if (this.hintT <= 0) this.hintEl.classList.remove('on'); }
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toastEl.classList.remove('on'); }
    if (this.areaT > 0) { this.areaT -= dt; if (this.areaT <= 0) this.areaEl.classList.remove('on'); }
    if (game.state === 'play') {
      if (game.input.pressed.pause) this.togglePause();
      const p = game.pc.pos;
      for (const a of AREAS) if (a.id !== this.area && a.test(p)) { this.area = a.id; this.showArea(a); break; }
    }
  }
}
export { store };
