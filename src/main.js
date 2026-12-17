import * as THREE from 'three';
import { Gfx } from './core/renderer.js';
import { generateTextures } from './gfx/texgen.js';
import { initMaterials } from './gfx/materials.js';
import { MOODS } from './world/world.js';
import { Game } from './game.js';
import { UI, store } from './ui/ui.js';

const params = new URLSearchParams(location.search);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function boot() {
  const canvas = document.getElementById('game');
  const ui = new UI(document.getElementById('ui'));
  ui.loading('Gathering light', 0.02); await nextFrame(); await nextFrame();
  const chosen = params.get('q') || store.get('q', null);
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const gfx = new Gfx(canvas, chosen || (coarse ? 'medium' : 'high'));
  window.__gfx = gfx; window.__MOODS = MOODS; window.THREE = THREE;
  ui.loading('Mixing pigments', 0.06); await nextFrame();
  const tex = await generateTextures(gfx.renderer, null);
  initMaterials(tex);
  if (params.get('lab') === 'mat') { (await import('./dev/matlab.js')).buildMatLab(gfx); }
  const game = new Game(gfx, params);
  window.__game = game; window.__ctx = game.ctx;
  game.ui = ui; ui.attach(game);
  for (const k of ['music', 'sfx']) { const v = store.get('vol.' + k, null); if (v !== null) game.audio.vol[k] = Number(v); }
  await game.build((label, k) => ui.loading(label, 0.1 + k * 0.9));
  window.addEventListener('resize', () => gfx.resize());
  window.__cam = params.get('cam') ? params.get('cam').split(',').map(Number) : null;

  const skip = params.has('tp') || params.has('play');
  if (skip) { ui.loadEl.remove(); game.begin(true); window.addEventListener('pointerdown', () => game.audio.start(), { once: true }); }
  else { game.title(); game.update(0.016); gfx.render(0.016); await nextFrame(); ui.showTitle(() => game.begin()); }

  // adaptive picture quality: step down if the device cannot hold a steady frame rate
  let slowT = 0, okT = 0; const auto = !chosen;
  let last = performance.now();
  // test hook: advance the simulation without rendering
  window.__sim = (sec, each) => { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) { if (each) each(i); game.update(1 / 30); } return game.pc.pos.toArray().map((v) => Math.round(v * 100) / 100); };
  function frame(now) {
    requestAnimationFrame(frame);
    const raw = (now - last) / 1000, dt = Math.min(Math.max(raw, 1 / 240), 0.05); last = now; // the first rAF stamp can precede `last`
    if (!window.__pause) game.update(params.get('dt') ? Number(params.get('dt')) : dt);
    const fixed = window.__cam;
    if (fixed) { gfx.camera.position.set(fixed[0], fixed[1], fixed[2]); gfx.camera.lookAt(fixed[3], fixed[4], fixed[5]); if (fixed[6]) { gfx.camera.fov = fixed[6]; gfx.camera.updateProjectionMatrix(); } }
    gfx.render(dt);
    if (auto && game.state === 'play' && !game.paused && document.visibilityState === 'visible' && raw < 0.5) {
      if (raw > 1 / 26) slowT += raw; else okT += raw;
      if (okT > 6) { okT = 0; slowT = 0; }
      if (slowT > 3.5) { slowT = 0; okT = 0; const q = gfx.qualityName, next = q === 'high' ? 'medium' : q === 'medium' ? 'low' : null; if (next) { gfx.setQuality(next); ui.toast('Picture softened to keep the journey smooth'); } }
    }
    window.__frames = (window.__frames || 0) + 1;
  }
  requestAnimationFrame(frame);
  window.__ready = true;
}
boot().catch((e) => { console.error(e); window.__error = String(e && e.stack || e); const l = document.querySelector('.loading .label'); if (l) l.textContent = 'The spell faltered: this browser could not start WebGL 2.'; });
