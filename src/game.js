// Game assembly: builds the world, the hero and the systems, and runs the frame loop.
import * as THREE from 'three';
import { G } from './gfx/materials.js';
import { World } from './world/world.js';
import { Stage } from './world/stage.js';
import { Physics } from './systems/physics.js';
import { FX } from './gfx/particles.js';
import { buildForest } from './world/forest.js';
import { buildForestProps } from './world/forestProps.js';
import { buildCastle, HALL } from './world/castle.js';
import { buildCaverns, CAVE } from './world/caverns.js';
import { smooth } from './core/util.js';
import { AudioSys } from './systems/audio.js';
import { store } from './ui/ui.js';
import { Character } from './player/character.js';
import { Controller } from './player/controller.js';
import { CameraRig } from './systems/camera.js';
import { Interactions } from './systems/interact.js';
import { Input } from './core/input.js';

const _o = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);
const NOUI = { prompt() {}, toast() {}, hint() {}, wisps() {}, cine() {}, ending() {}, togglePause() {}, update() {} };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Game {
  constructor(gfx, params) {
    this.gfx = gfx; this.params = params;
    this.physics = new Physics();
    this.fx = new FX(gfx.scene);
    this.world = new World(gfx, this.physics, this.fx);
    this.input = new Input(gfx.canvas);
    this.ui = NOUI; this.audio = new AudioSys(); this.state = 'boot';
    this.flags = {}; this.timers = [];
    this.ctx = { gfx, physics: this.physics, fx: this.fx, world: this.world, density: gfx.q.density, focus: new THREE.Vector3(0, 1, 0), camera: gfx.camera, game: this };
    this.time = 0; this.paused = false; this.started = false;
    this.stages = [];
    this.shots = {};
  }
  sfx(name, pos, o) { if (this.audio) this.audio.sfx(name, pos, o); }
  setQuality(name) { this.gfx.setQuality(name); store.set('q', name); }
  after(sec, fn) { this.timers.push({ t: sec, fn }); }
  cinematic(name) { const s = this.shots[name]; if (s) s(this); }

  async build(progress = () => {}) {
    const { ctx, world } = this;
    const step = async (label, k, fn) => { progress(label, k); await new Promise((r) => setTimeout(r, 30)); const t0 = performance.now(); fn(); console.log(label, Math.round(performance.now() - t0), 'ms'); };
    const only = this.params.get('only') || 'forest,castle,caverns';
    if (only.includes('forest')) await step('Growing the Emerald Forest', 0.2, () => {
      const s = new Stage('forest', -40, 153.6);
      buildForest(s, ctx); buildForestProps(s, ctx); s.finalize();
      world.addStage(s, -999, 204); this.stages.push(s); this.forest = s;
    });
    if (only.includes('castle')) await step('Raising the Forgotten Castle', 0.5, () => {
      const s = new Stage('castle', 153.6, 236);
      buildCastle(s, ctx); s.finalize();
      world.addStage(s, 92, 262); this.stages.push(s);
    });
    if (only.includes('caverns')) await step('Kindling the Crystal Caverns', 0.75, () => {
      const s = new Stage('caverns', 236, 400);
      buildCaverns(s, ctx); s.finalize();
      world.addStage(s, 214, 999); this.stages.push(s);
    });
    world.moodFn = (p) => {
      if (p.x < 160) return ['forest', 'castle', smooth(152, 160, p.x)];
      if (p.x < HALL.x0 + 3) return ['castle', 'hall', smooth(HALL.x0 - 1, HALL.x0 + 3, p.x)];
      if (p.x < 238) return ['hall', 'cave', smooth(2, -9, p.y)];
      return ['cave', 'cave', 0];
    };
    await step('Waking the wayfarer', 0.88, () => this._hero());
    await step('Polishing the lenses', 0.96, () => {
      // compile every realm's shaders up front so crossing a threshold never hitches
      for (const s of this.stages) s.group.visible = true;
      try { this.gfx.renderer.compile(this.gfx.scene, this.gfx.camera); } catch (e) { console.warn(e); }
      this._shots();
    });
    progress('Ready', 1);
  }

  _hero() {
    const { gfx, physics, fx } = this;
    this.char = new Character();
    gfx.scene.add(this.char.root, this.char.extras);
    const pc = this.pc = new Controller(physics, this.char, fx);
    this.interact = new Interactions(this);
    for (const s of this.stages) {
      pc.zones.climbs.push(...s.climbs); pc.zones.narrow.push(...s.narrow); pc.zones.checkpoints.push(...s.checkpoints);
      for (const d of s.dynamics) { d.object.updateMatrixWorld(true); const c = physics.addDynamic(d.object, d.geometry, d.surf); c.pushable = !!d.pushable; c.owner = d; d.collider = c; }
      this.interact.register(s);
    }
    pc.waterAt = (x, z) => { for (const s of this.stages) for (const w of s.waters) if (x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1 && w.bed(x, z) < w.y) return w.y; return -1e9; };
    pc.killY = (x, z) => { for (const s of this.stages) if (x >= s.x0 && x < s.x1 && s.kill) return s.kill(x, z); return -60; };
    pc.on.cast = () => this.interact.cast();
    pc.on.step = (surf, sp) => this.sfx('step', pc.pos, { surf, sp });
    pc.on.jump = (surf) => this.sfx('jump', pc.pos, { surf });
    pc.on.land = (v, surf) => { this.sfx('land', pc.pos, { surf, v }); if (v > 13) this.cam.shake(0.18); };
    pc.on.splash = () => this.sfx('splash', pc.pos);
    pc.on.respawn = () => { this.cam.snap = true; this.sfx('respawn', pc.pos); };
    this.cam = new CameraRig(gfx.camera, gfx);
    const keys = [], zones = [];
    for (const s of this.stages) { keys.push(...s.camKeys); zones.push(...s.camZones); }
    this.cam.setRail(keys); zones.forEach((z) => this.cam.addZone(z));
    this.spawn(...(this.params.get('tp') || '-8.5,0').split(',').map(Number));
  }

  // ------------------------------------------------------------ cinematic direction
  _shots() {
    const { cam, pc } = this;
    const hold = (on) => { pc.locked = on; this.ui.cine(on); };
    // title: a slow drift through the forest toward the sleeping wayshrine
    const sway = (t) => 31 - 5 * Math.cos(t / 9); // stays inside the clear glade view
    this.titleShot = { pos: (t, o) => { const u = sway(t); return o.set(-15.5 + u * 0.22, 4.6 + Math.sin(t * 0.13) * 0.3, 11.5 - u * 0.03); }, look: (t, o) => o.set(-1 + sway(t) * 0.2, 2.6, -5), fov: 40, blendIn: 0, bokeh: 2.2, focus: V(-6, 2, -1), range: 16 };
    this.shots.drawbridge = () => {
      hold(true);
      cam.play({ pos: (t, o) => o.set(138.6 + t * 0.25, 7.4 - t * 0.12, 13.5), look: V(149.2, 4.4, 0), fov: 41, dur: 5.4, blendIn: 1.3, blendOut: 1.6, bokeh: 1.2, focus: V(148, 4, 0), range: 22 });
      this.after(5.6, () => hold(false));
    };
    this.shots.ending = () => {
      const H = CAVE.heart; hold(true); this.flags.ending = true;
      cam.play({ pos: (t, o) => { const u = Math.min(t, 14), a = -0.5 + u * 0.06, R = 13 - u * 0.12; return o.set(H.x + Math.sin(a) * R, H.y + 3.2 + u * 0.08, H.z + Math.cos(a) * R); }, look: (t, o) => o.set(H.x, H.y + 1.5, H.z), fov: 44, blendIn: 2.2, bokeh: 1.4, focus: H, range: 18 });
      this.after(9.5, () => this.ui.ending(this.interact.count, this.interact.total, () => { cam.release(2.4); hold(false); }));
    };
  }
  /** Shows the title drift; begin() hands control to the player. */
  title() { this.state = 'title'; this.pc.locked = true; this.cam.play(this.titleShot); }
  begin(instant) {
    this.state = 'play'; this.pc.locked = false;
    if (this.audio) { this.audio.start(); this.audio.playMusic(true); }
    if (instant) { this.cam.shot = null; this.cam.shotW = 0; this.cam.snap = true; } else { this.cam.release(3.2); this.after(3.4, () => this.ui.hint('move', true)); }
  }

  /** Drops the hero onto the ground at x,z (optionally from height y). */
  spawn(x, z, y) {
    const h = this.physics.raycast(_o.set(x, y ?? 60, z), _down, 200);
    const gy = h ? h.point.y : 0;
    this.pc.teleport(x, gy + 0.02, z, Math.PI / 2);
    this.pc.setCheckpoint(this.pc.pos);
    this.cam.snap = true;
  }

  update(dt) {
    const { pc, cam, world, ctx, input } = this;
    this.time += dt;
    G.uTime.value += dt;
    input.update();
    if (this.paused) { if (input.pressed.pause) this.ui.togglePause(false); return; }
    for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; t.t -= dt; if (t.t <= 0) { this.timers.splice(i, 1); t.fn(this); } }
    for (const s of this.stages) if (s.group.visible) for (const d of s.dynamics) if (d.update) d.update(dt, this.time, ctx);
    this.physics.syncDynamics();
    pc.update(dt, input, cam);
    ctx.focus.copy(pc.pos);
    cam.update(dt, pc);
    world.update(dt, ctx);
    this.interact.update(dt, this.time);
    this.fx.update(dt);
    this.ui.update(dt, this);
    if (this.audio) this.audio.update(dt, this);
    this.gfx.setBlack(Math.max(pc.fade, this.black || 0));
  }
}
