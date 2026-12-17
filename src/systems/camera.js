// Cinematic side-scrolling camera with real depth. A rail of keyframes along the
// journey (world X) defines distance, pitch, yaw, lens and framing; zone overrides
// blend in composed shots; cinematic shots take over for the title, reveals and ending.
import * as THREE from 'three';
import { clamp, damp, lerp, smooth, noise2 } from '../core/util.js';
import { G } from '../gfx/materials.js';

const KEYS = ['dist', 'pitch', 'yaw', 'fov', 'lift', 'z0', 'zf', 'lead', 'side'];
const DEF = { dist: 13, pitch: 0.2, yaw: 0, fov: 40, lift: 1.5, z0: 0, zf: 0.6, lead: 2.2, side: 0 };
const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _l = new THREE.Vector3(), _n = new THREE.Vector3();
const val = (v, p) => (typeof v === 'function' ? v(p) : v);

export class CameraRig {
  constructor(camera, gfx) {
    this.camera = camera; this.gfx = gfx;
    this.rail = [];       // [{ x, ...params }]
    this.zones = [];      // [{ test(p), w, ...params, blend }]
    this.focus = new THREE.Vector3(); this.anchorY = 0; this.lead = new THREE.Vector3();
    this.cur = { ...DEF }; this.tgt = { ...DEF };
    this.right = new THREE.Vector3(1, 0, 0); this.fwd = new THREE.Vector3(0, 0, -1);
    this.shot = null; this.shotW = 0; this.shotIn = 1; this.shotT = 0; this.shotPos = new THREE.Vector3(); this.shotLook = new THREE.Vector3(); this.shotFov = 40;
    this.trauma = 0; this.t = 0; this.snap = true;
    this.look = new THREE.Vector3(); this.pos = new THREE.Vector3();
    this.dofBokeh = 1.5; this.cineBokeh = 3.2;
    this.zoomKick = 0;
  }
  setRail(keys) { this.rail = keys.slice().sort((a, b) => a.x - b.x).map((k) => ({ ...DEF, ...k })); }
  addZone(z) { z.w = 0; this.zones.push(z); return z; }
  shake(a) { this.trauma = Math.min(1, this.trauma + a); }
  /** shot: { pos(t)->Vector3 | Vector3, look(t)|Vector3, fov, dur?, blendIn, blendOut, onEnd? } */
  play(shot) { this.shot = shot; this.shotT = 0; this.shotIn = shot.blendIn ?? 1.2; if (this.shotIn <= 0) this.shotW = 1; }
  release(blend = 1.4) { if (this.shot) { this.shotOut = blend; this.shotReleasing = true; } }

  _rail(x, out) {
    const r = this.rail;
    if (!r.length) return Object.assign(out, DEF);
    let i = 0; while (i < r.length - 2 && x > r[i + 1].x) i++;
    const a = r[i], b = r[Math.min(i + 1, r.length - 1)];
    const t = a === b ? 0 : smooth(a.x, b.x, x);
    for (const k of KEYS) out[k] = lerp(a[k], b[k], t);
    return out;
  }

  /** hero: { pos, vel, grounded, climbing } */
  update(dt, hero) {
    this.t += dt;
    const p = hero.pos, T = this._rail(p.x, this.tgt);
    for (const z of this.zones) {
      z.w = damp(z.w, z.test(p) ? 1 : 0, z.blend ?? 1.6, dt);
      if (this.snap) z.w = z.test(p) ? 1 : 0;
      if (z.w < 0.002) continue;
      const w = z.w * z.w * (3 - 2 * z.w);
      for (const k of KEYS) if (z[k] !== undefined) T[k] = lerp(T[k], val(z[k], p), w);
    }
    const C = this.cur, lam = this.snap ? 1e6 : 2.4;
    for (const k of KEYS) C[k] = damp(C[k], T[k], lam, dt);
    // --- focus point: steady in Y while jumping, eased in depth
    if (hero.grounded || hero.climbing || this.snap) this.anchorY = damp(this.anchorY, p.y, this.snap ? 1e6 : hero.climbing ? 5 : 3.6, dt);
    else {
      if (p.y > this.anchorY + 2.4) this.anchorY = damp(this.anchorY, p.y - 2.4, 6, dt);
      if (p.y < this.anchorY - 0.6) this.anchorY = damp(this.anchorY, p.y + 0.6, 7, dt);
    }
    const sp = Math.hypot(hero.vel.x, hero.vel.z);
    _v.set(hero.vel.x, 0, hero.vel.z).multiplyScalar(sp > 0.5 ? C.lead / 5.7 : 0);
    this.lead.x = damp(this.lead.x, _v.x, 1.6, dt); this.lead.z = damp(this.lead.z, _v.z * 0.4, 1.6, dt);
    const fx = p.x + this.lead.x, fz = C.z0 + (p.z - C.z0) * C.zf + this.lead.z, fy = this.anchorY + C.lift;
    const fl = this.snap ? 1e6 : 6;
    this.focus.set(damp(this.focus.x, fx, fl, dt), damp(this.focus.y, fy, fl, dt), damp(this.focus.z, fz, fl, dt));
    // --- orbit placement
    const d = C.dist * (1 + this.zoomKick), cp = Math.cos(C.pitch), sy = Math.sin(C.yaw), cy = Math.cos(C.yaw);
    this.zoomKick = damp(this.zoomKick, 0, 1.2, dt);
    this.pos.set(this.focus.x + sy * cp * d, this.focus.y + Math.sin(C.pitch) * d, this.focus.z + cy * cp * d);
    this.look.copy(this.focus);
    this.look.x += cy * C.side; this.look.z -= sy * C.side; this.pos.x += cy * C.side; this.pos.z -= sy * C.side;
    let fov = C.fov;
    // movement basis for the controller (camera-relative on the ground plane)
    this.right.set(cy, 0, -sy); this.fwd.set(-sy, 0, -cy);

    // --- cinematic shot blend
    if (this.shot) {
      const s = this.shot; this.shotT += dt;
      if (this.shotReleasing) { this.shotW -= dt / Math.max(this.shotOut, 1e-3); if (this.shotW <= 0) { this.shotW = 0; this.shot = null; this.shotReleasing = false; if (s.onEnd) s.onEnd(); } }
      else { this.shotW = Math.min(1, this.shotW + dt / Math.max(this.shotIn, 1e-3)); if (s.dur && this.shotT > s.dur) this.release(s.blendOut ?? 1.4); }
      if (this.shot || this.shotW > 0) {
        const sp2 = typeof s.pos === 'function' ? s.pos(this.shotT, this.shotPos) : s.pos, sl = typeof s.look === 'function' ? s.look(this.shotT, this.shotLook) : s.look;
        const w = this.shotW * this.shotW * (3 - 2 * this.shotW);
        this.pos.lerp(sp2, w); this.look.lerp(sl, w); fov = lerp(fov, val(s.fov ?? fov, this.shotT), w);
      }
    }
    // --- shake
    const cam = this.camera;
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const sh = this.trauma * this.trauma;
    cam.position.copy(this.pos);
    if (sh > 1e-4) { cam.position.x += noise2(this.t * 23, 1) * sh * 0.35; cam.position.y += noise2(this.t * 23, 7) * sh * 0.35; }
    // subtle handheld drift keeps still frames alive
    cam.position.x += Math.sin(this.t * 0.31) * 0.05; cam.position.y += Math.sin(this.t * 0.23 + 1) * 0.04;
    cam.lookAt(this.look);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();

    // --- hero visibility: dither-fade anything between the lens and the hero
    _p.set(p.x, p.y + 0.9, p.z);
    const vd = _l.copy(_p).applyMatrix4(cam.matrixWorldInverse).z * -1;
    _n.copy(_p).project(cam);
    G.uFade.value.set(_n.x, _n.y, vd, this.shotW > 0.6 ? 0 : 1);
    // --- depth of field tracks the hero (stronger during cinematic shots)
    const focusD = this.shotW > 0.5 && this.shot && this.shot.focus ? cam.position.distanceTo(this.shot.focus) : Math.max(2, vd);
    const bokeh = lerp(this.dofBokeh, this.shot && this.shot.bokeh !== undefined ? this.shot.bokeh : this.cineBokeh, this.shotW);
    this.gfx.setFocus(focusD, lerp(Math.max(14, focusD * 1.6), this.shot && this.shot.range ? this.shot.range : 9, this.shotW), bokeh);
    this.snap = false;
  }
}
