// Interaction layer: a small set of polished, reusable mechanisms —
// levers, magic-woken crystals and lanterns, moving platforms, pushable rune
// blocks, pressure plates, rising gates, a drawbridge and collectible wisps.
import * as THREE from 'three';
import { clamp, damp, lerp, smooth, TAU, merge, xform, ensureColor, paint, setAttr, RNG, mat4 } from '../core/util.js';
import { M, enhance } from '../gfx/materials.js';
import { box, lathe, tube, plank } from '../gen/geo.js';
import { SURF } from './physics.js';
import { makeGlowTex } from '../player/character.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const ni = (g) => (g.index ? g.toNonIndexed() : g);

function meshOf(mat, geo, parent, cast = true) {
  const m = new THREE.Mesh(ensureColor(geo), mat); m.castShadow = cast; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
function glowMat(color, intensity = 0) {
  const m = new THREE.MeshStandardMaterial({ color: 0x111418, emissive: color, emissiveIntensity: intensity, roughness: 0.18, flatShading: true, envMapIntensity: 2 });
  return enhance(m, { rim: 1.2 });
}

/** A few glowing strokes forming an invented rune (XY plane, centred). */
export function runeGlyph(seed, size = 0.5) {
  const rng = new RNG(seed * 13 + 1), parts = [];
  const pts = [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  let cur = rng.int(0, 8);
  const n = rng.int(4, 6);
  for (let i = 0; i < n; i++) {
    let nx = rng.int(0, 8); if (nx === cur) nx = (nx + 4) % 9;
    const a = pts[cur], b = pts[nx], len = Math.hypot(b[0] - a[0], b[1] - a[1]) * size * 0.5;
    parts.push(xform(new THREE.BoxGeometry(len + size * 0.07, size * 0.075, 0.02), { p: [(a[0] + b[0]) * size * 0.25, (a[1] + b[1]) * size * 0.25, 0], r: [0, 0, Math.atan2(b[1] - a[1], b[0] - a[0])] }));
    cur = nx;
  }
  parts.push(xform(new THREE.TorusGeometry(size * 0.78, size * 0.03, 4, 28), {}));
  const g = merge(parts.map(ni));
  return g;
}
export function tintGlow(g, color, glow = 1) { const c = new THREE.Color(color); paint(g, () => [c.r, c.g, c.b]); setAttr(g, 'aGlow', glow); return g; }

// ---------------------------------------------------------------- builders

/** Collectible light-wisp. */
export function wisp(S, x, y, z, hidden = false) {
  const w = { pos: V(x, y, z), taken: false, hidden, stage: S };
  S.wisps.push(w);
  return w;
}

/** Floor lever. opts: { onPull(game), prompt, ry } */
export function lever(S, m, o = {}) {
  S.add(M.stoneBlock, merge([xform(box(0.9, 0.3, 0.6, 0.06), { p: [0, 0.15, 0] }), xform(box(0.6, 0.22, 0.4, 0.05), { p: [0, 0.4, 0] })].map(ni)), m);
  S.add(M.bronze, merge([xform(new THREE.CylinderGeometry(0.16, 0.16, 0.3, 12), { r: [Math.PI / 2, 0, 0], p: [0, 0.55, 0] }), xform(new THREE.TorusGeometry(0.2, 0.03, 6, 16), { p: [0, 0.55, 0.16] }), xform(new THREE.TorusGeometry(0.2, 0.03, 6, 16), { p: [0, 0.55, -0.16] })].map(ni)), m);
  S.solid(new THREE.BoxGeometry(0.9, 0.6, 0.6), m.clone().multiply(mat4([0, 0.3, 0])));
  const arm = new THREE.Group();
  meshOf(M.iron, xform(new THREE.CylinderGeometry(0.035, 0.045, 1.15, 8), { p: [0, 0.57, 0] }), arm);
  const knobMat = glowMat(o.color || 0xffc060, 0.4);
  const knob = meshOf(knobMat, xform(new THREE.OctahedronGeometry(0.1, 0), { p: [0, 1.2, 0], s: [0.8, 1.3, 0.8] }), arm, false);
  arm.applyMatrix4(m.clone().multiply(mat4([0, 0.55, 0])));
  const baseQ = arm.quaternion.clone();
  S.group.add(arm);
  const pos = V(0, 0.8, 0).applyMatrix4(m);
  const api = { pos, radius: 1.7, prompt: o.prompt || 'Pull the lever', enabled: true, pulled: false, a: -0.62, target: -0.62 };
  api.use = (game) => {
    if (api.pulled && o.once !== false) return;
    api.pulled = !api.pulled; api.target = api.pulled ? 0.62 : -0.62;
    if (o.once !== false) api.enabled = false;
    game.sfx('lever', pos);
    knobMat.emissiveIntensity = api.pulled ? 4 : 0.4;
    if (o.onPull) o.onPull(game, api.pulled);
  };
  S.interactables.push(api);
  const zq = new THREE.Quaternion(), Z = V(0, 0, 1);
  S.updaters.push((dt) => { api.a = damp(api.a, api.target, 9, dt); arm.quaternion.copy(baseQ).multiply(zq.setFromAxisAngle(Z, -api.a)); });
  return api;
}

/**
 * A slumbering crystal on a carved pedestal; a spell from the staff wakes it.
 * opts: { color, h, onWake(game), note, size, pedestal }
 */
export function crystalSwitch(S, m, o = {}) {
  const { color = 0x6fe0ff, h = 1.0, size = 1, pedestal = true } = o;
  if (pedestal) {
    S.add(M.carved, merge([lathe([[0.5, 0], [0.52, 0.12], [0.36, 0.22], [0.3, h * 0.55], [0.38, h * 0.9], [0.46, h]], 10), xform(box(1.1, 0.16, 1.1, 0.04), { p: [0, 0.08, 0] })].map(ni)), m);
    S.solid(new THREE.CylinderGeometry(0.42, 0.5, h, 8), m.clone().multiply(mat4([0, h / 2, 0])));
    S.add(M.bronze, lathe([[0.4, h], [0.44, h + 0.04], [0.3, h + 0.1], [0.12, h + 0.12]], 10), m);
  }
  const mat = glowMat(color, 0.12);
  const grp = new THREE.Group();
  const rng = new RNG(o.seed || 3);
  const main = meshOf(mat, xform(new THREE.OctahedronGeometry(0.3 * size, 0), { s: [0.72, 1.7, 0.72] }), grp, false);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; meshOf(mat, xform(new THREE.OctahedronGeometry(0.14 * size, 0), { s: [0.7, 1.6, 0.7], p: [Math.cos(a) * 0.24 * size, -0.22 * size, Math.sin(a) * 0.24 * size], r: [rng.range(-0.4, 0.4), 0, rng.range(-0.4, 0.4)] }), grp, false); }
  grp.applyMatrix4(m.clone().multiply(mat4([0, (pedestal ? h : 0) + 0.62 * size, 0])));
  S.group.add(grp);
  const pos = grp.position.clone();
  const src = S.light(pos.x, pos.y, pos.z, color, o.intensity ?? 9, o.dist ?? 11, 0.03); src.on = 0;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTex(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.position.copy(pos); halo.scale.setScalar(2.4 * size); S.group.add(halo);
  const y0 = pos.y;
  const api = { pos, radius: o.radius ?? 8, awake: false, v: 0, enabled: true, mat, src };
  api.wake = (game, silent) => {
    if (api.awake) return false;
    api.awake = true;
    if (!silent) { game.fx.burst(pos, color, 46, 3.4, 0.2, 1.3); game.fx.rise(pos, color, 22, 0.5, 1.6); game.sfx('crystal', pos, { note: o.note ?? 0 }); game.cam.shake(0.12); }
    if (o.onWake) o.onWake(game, api);
    return true;
  };
  api.onCast = api.wake;
  S.castables.push(api);
  S.updaters.push((dt, t, ctx) => {
    api.v = damp(api.v, api.awake ? 1 : 0, 2.5, dt);
    mat.emissiveIntensity = 0.12 + api.v * (3.6 + 0.5 * Math.sin(t * 2.3 + pos.x));
    src.on = api.v; halo.material.opacity = api.v * 0.5;
    grp.position.y = y0 + api.v * (0.12 + Math.sin(t * 1.3 + pos.x) * 0.05);
    main.rotation.y += dt * (0.15 + api.v * 0.6);
    if (api.awake && Math.random() < dt * 5) ctx.fx.rise(pos, color, 1, 0.35 * size, 0.7, 0.1);
  });
  return api;
}

/**
 * Moving platform. opts: { parts: [[material, geometry]...], a, b, speed, wait, active, surf, mode: 'pingpong'|'once', coll }
 * Geometry is authored around the platform origin (top surface at y = 0).
 */
export function platform(S, o) {
  const grp = new THREE.Group();
  for (const [mat, geo] of o.parts) { const me = meshOf(mat, geo, grp); if (mat.userData.depthMat) me.customDepthMaterial = mat.userData.depthMat; }
  grp.position.copy(o.a);
  S.group.add(grp);
  const coll = o.coll || merge(o.parts.map((p) => ni(p[1].clone())));
  const len = o.a.distanceTo(o.b), speed = o.speed ?? 2.2, wait = o.wait ?? 1.2;
  const api = { object: grp, geometry: coll, surf: o.surf ?? SURF.wood, active: !!o.active, t: 0, dir: 1, hold: 0, len, moving: false };
  api.update = (dt, time, ctx) => {
    let was = api.t;
    if (api.active) {
      if (api.hold > 0) api.hold -= dt;
      else {
        api.t += api.dir * (speed / len) * dt;
        if (api.t >= 1) { api.t = 1; if (o.mode === 'once') { if (!api.arrived) { api.arrived = true; if (o.onArrive) o.onArrive(ctx.game); } } else { api.dir = -1; api.hold = wait; } }
        if (api.t <= 0) { api.t = 0; api.dir = 1; api.hold = wait; }
      }
    }
    const e = api.t * api.t * (3 - 2 * api.t);
    grp.position.lerpVectors(o.a, o.b, e);
    if (o.bob) grp.position.y += Math.sin(time * 1.1 + o.a.x) * o.bob;
    api.moving = was !== api.t;
    if (o.onUpdate) o.onUpdate(api, dt, time, ctx);
  };
  S.dynamics.push(api);
  return api;
}

/** Pushable rune block sliding along a groove from a to b. */
export function pushBlock(S, o) {
  const { a, b, size = 1.3, color = 0x7fe6ff } = o;
  const grp = new THREE.Group(), s = size;
  meshOf(M.carvedClean, box(s, s, s, 0.07), grp);
  const fr = [];
  for (const [ax, sg] of [[0, 1], [0, -1], [2, 1], [2, -1]]) {
    const g = runeGlyph((o.seed || 5) + ax + sg, s * 0.52);
    xform(g, ax === 0 ? { r: [0, sg * Math.PI / 2, 0], p: [sg * (s / 2 + 0.012), 0, 0] } : { r: [0, sg > 0 ? 0 : Math.PI, 0], p: [0, 0, sg * (s / 2 + 0.012)] });
    fr.push(g);
  }
  const runeMat = new THREE.MeshStandardMaterial({ color: 0x0a1418, emissive: color, emissiveIntensity: 1.4 }); enhance(runeMat, {});
  meshOf(runeMat, merge(fr), grp, false);
  const corners = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push(xform(box(0.24, 0.24, 0.24, 0.03), { p: [sx * (s / 2 - 0.09), sy * (s / 2 - 0.09), sz * (s / 2 - 0.09)] }));
  meshOf(M.bronze, merge(corners.map(ni)), grp);
  grp.position.copy(a); grp.position.y += s / 2;
  S.group.add(grp);
  const dir = b.clone().sub(a), len = dir.length(); dir.normalize();
  // groove in the floor
  const yaw = Math.atan2(dir.x, dir.z);
  S.add(M.dark, xform(new THREE.BoxGeometry(0.5, 0.02, len + s * 0.6), {}), mat4([(a.x + b.x) / 2, a.y + 0.012, (a.z + b.z) / 2], [0, yaw, 0]), { cast: false });
  S.add(M.bronze, merge([xform(new THREE.BoxGeometry(0.06, 0.03, len + s * 0.6), { p: [0.28, 0, 0] }), xform(new THREE.BoxGeometry(0.06, 0.03, len + s * 0.6), { p: [-0.28, 0, 0] })]), mat4([(a.x + b.x) / 2, a.y + 0.015, (a.z + b.z) / 2], [0, yaw, 0]), { cast: false });
  const api = { object: grp, geometry: new THREE.BoxGeometry(s, s, s), surf: SURF.stone, pushable: true, d: 0, len, dir, a, glow: runeMat, vel: 0, moved: 0 };
  api.update = (dt, time, ctx) => {
    const pc = ctx.game.pc;
    let want = 0;
    if (pc.pushing && pc.pushing.owner === api) {
      const along = pc.pushDir.dot(dir);
      _v.copy(grp.position).sub(pc.pos); _v.y = 0;
      if (Math.abs(along) > 0.55 && _v.dot(dir) * Math.sign(along) > 0.2) want = Math.sign(along) * 1.45;
    }
    api.vel = damp(api.vel, want, 12, dt);
    const nd = clamp(api.d + api.vel * dt, 0, len);
    api.moving = Math.abs(nd - api.d) > 1e-5;
    if (api.moving) {
      api.moved += Math.abs(nd - api.d);
      if (api.moved > 0.35) { api.moved = 0; ctx.fx.dust(_w.set(grp.position.x, a.y, grp.position.z), 0xbdb6a8, 2, 0.6, 0.6, 0.22); }
      ctx.game.sfx('scrape', grp.position, { loop: true });
    }
    api.d = nd;
    grp.position.set(a.x + dir.x * nd, a.y + s / 2, a.z + dir.z * nd);
    runeMat.emissiveIntensity = 1.2 + 0.5 * Math.sin(time * 2) + (api.moving ? 1.5 : 0) + (api.locked ? 2.5 : 0);
    if (o.onUpdate) o.onUpdate(api, ctx);
  };
  S.dynamics.push(api);
  return api;
}

/** Pressure plate; pressed by the hero or by any listed push blocks. */
export function pressurePlate(S, m, o = {}) {
  const { size = 1.5, blocks = [], color = 0x7fe6ff } = o;
  S.add(M.stoneBlock, merge([xform(box(size + 0.5, 0.12, 0.25, 0.03), { p: [0, 0.03, size / 2 + 0.12] }), xform(box(size + 0.5, 0.12, 0.25, 0.03), { p: [0, 0.03, -size / 2 - 0.12] }), xform(box(0.25, 0.12, size, 0.03), { p: [size / 2 + 0.12, 0.03, 0] }), xform(box(0.25, 0.12, size, 0.03), { p: [-size / 2 - 0.12, 0.03, 0] })].map(ni)), m);
  const grp = new THREE.Group();
  meshOf(M.carvedClean, xform(box(size, 0.16, size, 0.03), { p: [0, 0, 0] }), grp);
  const rm = new THREE.MeshStandardMaterial({ color: 0x0a1418, emissive: color, emissiveIntensity: 0.5 }); enhance(rm, {});
  meshOf(rm, xform(runeGlyph(o.seed || 9, size * 0.55), { r: [-Math.PI / 2, 0, 0], p: [0, 0.09, 0] }), grp, false);
  grp.applyMatrix4(m); S.group.add(grp);
  const pos = grp.position.clone(), y0 = pos.y + 0.06;
  const api = { pos, pressed: false, v: 0 };
  S.updaters.push((dt, t, ctx) => {
    const p = ctx.game.pc.pos;
    let on = ctx.game.pc.grounded && Math.abs(p.x - pos.x) < size / 2 && Math.abs(p.z - pos.z) < size / 2 && Math.abs(p.y - pos.y) < 0.6;
    for (const b of blocks) if (Math.abs(b.object.position.x - pos.x) < size * 0.45 && Math.abs(b.object.position.z - pos.z) < size * 0.45) { on = true; b.locked = true; } else b.locked = false;
    if (on !== api.pressed) { api.pressed = on; ctx.game.sfx(on ? 'plateDown' : 'plateUp', pos); if (on && o.onDown) o.onDown(ctx.game); if (!on && o.onUp) o.onUp(ctx.game); }
    api.v = damp(api.v, on ? 1 : 0, 10, dt);
    grp.position.y = y0 - api.v * 0.09;
    rm.emissiveIntensity = 0.5 + api.v * 3.5;
  });
  return api;
}

/** A barrier that slides by `travel` (Vector3) when opened. parts: [[mat, geo]], origin = pos. */
export function gate(S, o) {
  const grp = new THREE.Group();
  for (const [mat, geo] of o.parts) meshOf(mat, geo, grp);
  grp.position.copy(o.pos); if (o.ry) grp.rotation.y = o.ry;
  S.group.add(grp);
  const api = { object: grp, geometry: o.coll || merge(o.parts.map((p) => ni(p[1].clone()))), surf: SURF.stone, v: 0, target: o.open ? 1 : 0, was: 0 };
  api.open = (v = 1) => { api.target = v; };
  api.update = (dt, t, ctx) => {
    const sp = (api.target < api.v ? (o.closeSpeed ?? 1.6) : (o.speed ?? 0.45)) * dt;
    const before = api.v;
    api.v += clamp(api.target - api.v, -sp, sp);
    const e = api.v * api.v * (3 - 2 * api.v);
    grp.position.copy(o.pos).addScaledVector(o.travel, e);
    if (before !== api.v) { ctx.game.sfx(o.sound || 'stoneSlide', grp.position, { loop: true }); if (Math.random() < dt * 6) ctx.fx.dust(_v.copy(o.pos), 0xbdb6a8, 1, 1.2, 0.7, 0.2); if (api.v === api.target) { ctx.game.sfx('thud', grp.position); ctx.game.cam.shake(0.25); } }
  };
  S.dynamics.push(api);
  return api;
}

/**
 * Drawbridge hinged at `pivot`, deck extending along -X when lowered (toward the forest bank).
 * opts: { pivot, length, width, towerTop: [V, V] (chain anchors) }
 */
export function drawbridge(S, o) {
  const { pivot, length = 12, width = 3.4 } = o;
  const grp = new THREE.Group();
  const n = Math.round(length / 0.5), parts = [];
  for (let i = 0; i < n; i++) { const p = plank(width, length / n - 0.03, 0.16, i); xform(p, { p: [-(i + 0.5) * (length / n), -0.08, 0] }); parts.push(p); }
  meshOf(M.wood, merge(parts), grp);
  const beams = [];
  for (const sz of [-1, 1]) beams.push(xform(box(length, 0.26, 0.26, 0.04), { p: [-length / 2, -0.26, sz * (width / 2 - 0.25)] }));
  for (const sz of [-1, 1]) beams.push(xform(box(length, 0.14, 0.14, 0.03), { p: [-length / 2, 0.07, sz * (width / 2 - 0.08)] }));
  meshOf(M.woodDark, merge(beams.map(ni)), grp);
  const iron = [];
  for (let i = 0; i < 5; i++) iron.push(xform(box(0.14, 0.05, width, 0.01), { p: [-(i + 0.5) * (length / 5), 0.012, 0] }));
  for (const sz of [-1, 1]) iron.push(xform(new THREE.TorusGeometry(0.14, 0.03, 6, 12), { p: [-length + 0.6, 0.16, sz * (width / 2 - 0.1)], r: [0, Math.PI / 2, 0] }));
  meshOf(M.iron, merge(iron.map(ni)), grp);
  grp.position.copy(pivot);
  S.group.add(grp);
  const up = o.upAngle ?? 1.25;
  // chains (re-aimed every frame)
  const chains = [];
  for (const sz of [-1, 1]) { const c = meshOf(M.iron, new THREE.CylinderGeometry(0.035, 0.035, 1, 5), S.group, false); chains.push({ m: c, sz }); }
  const api = { object: grp, geometry: xform(new THREE.BoxGeometry(length, 0.3, width), { p: [-length / 2, -0.15, 0] }), surf: SURF.wood, v: 0, target: 0, vel: 0, done: false };
  api.lower = () => { api.target = 1; };
  const Y = V(0, 1, 0);
  api.update = (dt, t, ctx) => {
    if (api.target > api.v) {
      api.vel = Math.min(api.vel + dt * 0.22, 0.42); api.v = Math.min(1, api.v + api.vel * dt);
      ctx.game.sfx('chain', pivot, { loop: true });
      if (api.v >= 1 && !api.done) { api.done = true; ctx.game.sfx('thud', pivot, { big: true }); ctx.game.cam.shake(0.55); for (let i = 0; i < 5; i++) ctx.fx.dust(_v.set(pivot.x - length + 0.5, pivot.y, pivot.z + (i - 2) * 0.7), 0xc9b08a, 4, 0.8, 1.1, 0.35); if (o.onDown) o.onDown(ctx.game); }
    }
    const bounce = api.done ? 0 : 0;
    grp.rotation.z = -(1 - api.v) * up + bounce; // rotates the far end upward
    for (const c of chains) {
      grp.updateMatrixWorld();
      const tip = _v.set(-length + 0.6, 0.16, c.sz * (width / 2 - 0.1)).applyMatrix4(grp.matrixWorld);
      const top = o.anchors[c.sz < 0 ? 0 : 1];
      const d = _w.copy(top).sub(tip), l = d.length();
      c.m.position.copy(tip).addScaledVector(d, 0.5); c.m.scale.set(1, l, 1); c.m.quaternion.setFromUnitVectors(Y, d.normalize());
    }
  };
  S.dynamics.push(api);
  return api;
}

// ---------------------------------------------------------------- runtime

export class Interactions {
  constructor(game) {
    this.game = game; this.items = []; this.castables = []; this.wisps = []; this.triggers = [];
    this.current = null; this.count = 0; this.total = 0; this.pulse = null;
  }
  register(stage) {
    this.items.push(...stage.interactables); this.castables.push(...(stage.castables || [])); this.triggers.push(...stage.triggers);
    for (const w of stage.wisps) {
      const g = new THREE.Group();
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTex(), color: 0xffe9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      sp.scale.setScalar(1.3); g.add(sp);
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5, 2.6) })); g.add(core);
      g.position.copy(w.pos); stage.group.add(g);
      w.obj = g; w.core = core; w.sprite = sp; w.src = stage.light(w.pos.x, w.pos.y, w.pos.z, 0xffdc8a, 3.2, 6, 0.04);
      this.wisps.push(w); this.total++;
    }
    // expanding spell ring
    if (!this.pulse) {
      const g = new THREE.RingGeometry(0.92, 1, 48); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 3.2, 4.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false; m.renderOrder = 9; this.game.gfx.scene.add(m); this.pulse = { m, t: 1 };
    }
  }

  /** Called at the release moment of the cast animation. */
  cast() {
    const g = this.game, ch = g.char;
    const o = ch.crystal.getWorldPosition(new THREE.Vector3());
    g.fx.burst(o, 0x8fe6ff, 30, 4.2, 0.16, 0.9, 0.2);
    g.sfx('cast', o);
    this.pulse.m.position.set(g.pc.pos.x, g.pc.pos.y + 0.25, g.pc.pos.z); this.pulse.t = 0; this.pulse.m.visible = true;
    let n = 0;
    for (const c of this.castables) {
      const d = c.pos.distanceTo(g.pc.pos);
      if (c.enabled && d < c.radius && c.onCast(g)) { n++; this._beam(o, c.pos); }
    }
    if (!n) g.sfx('castFizz', o);
  }
  _beam(a, b) {
    const fx = this.game.fx, p = new THREE.Vector3();
    for (let i = 0; i < 26; i++) { p.lerpVectors(a, b, i / 25); p.y += Math.sin((i / 25) * Math.PI) * 0.6; fx.trail(p, 0x9fe8ff, 0.16); }
  }

  update(dt, time) {
    const g = this.game, pc = g.pc, p = pc.pos;
    // prompts
    let best = null, bd = 1e9;
    for (const it of this.items) {
      if (!it.enabled) continue;
      const d = Math.hypot(it.pos.x - p.x, it.pos.z - p.z);
      if (d < it.radius && Math.abs(it.pos.y - p.y) < 2.4 && d < bd) { bd = d; best = it; }
    }
    if (best !== this.current) { this.current = best; g.ui.prompt(best ? best.prompt : null); }
    if (best && g.input.pressed.interact && pc.grounded && !pc.locked) {
      const it = best;
      // face the object
      pc.yaw = Math.atan2(it.pos.x - p.x, it.pos.z - p.z);
      pc.startAct(() => it.use(g));
    }
    if (g.input.pressed.cast && !pc.locked && pc.startCast()) { /* released via pc.on.cast */ }
    // wisps
    for (const w of this.wisps) {
      if (w.taken) { if (w.fly > 0) { w.fly -= dt; w.obj.position.lerp(_v.set(p.x, p.y + 1.2, p.z), 1 - Math.exp(-dt * 9)); w.obj.scale.setScalar(Math.max(0.01, w.fly / 0.5)); if (w.fly <= 0) w.obj.visible = false; } continue; }
      if (Math.abs(w.pos.x - p.x) > 45) continue;
      w.obj.position.y = w.pos.y + Math.sin(time * 1.6 + w.pos.x) * 0.16;
      w.core.rotation.y = time * 2; w.sprite.scale.setScalar(1.25 + Math.sin(time * 3.1 + w.pos.x) * 0.15);
      if (Math.random() < dt * 3) g.fx.trail(w.obj.position, 0xffe9a0, 0.09);
      if (_v.set(p.x, p.y + 0.9, p.z).distanceTo(w.obj.position) < 1.25) {
        w.taken = true; w.fly = 0.5; w.src.on = 0; this.count++;
        g.fx.burst(w.obj.position, 0xffe9a0, 36, 3, 0.16, 1.1); g.sfx('wisp', w.pos, { n: this.count });
        g.ui.wisps(this.count, this.total);
      }
    }
    // triggers
    for (const t of this.triggers) { if (t.done) continue; if (t.test(p, pc)) { if (t.once !== false) t.done = true; t.fn(g); } }
    // spell ring
    const pu = this.pulse;
    if (pu && pu.t < 1) { pu.t += dt / 0.7; const r = 0.4 + pu.t * 7.5; pu.m.scale.set(r, 1, r); pu.m.material.opacity = (1 - pu.t) * (1 - pu.t) * 0.8; if (pu.t >= 1) pu.m.visible = false; }
  }
}
