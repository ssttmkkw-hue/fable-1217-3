// Hero movement: a floating capsule resolved against the BVH world, with ground probes
// for stepping / slope snapping, coyote time, jump buffering, variable jump height,
// moving-platform carry, vine climbing, beam balancing, pushing and checkpoint respawn.
import * as THREE from 'three';
import { clamp, damp, dampAngle, lerp } from '../core/util.js';
import { SURF } from '../systems/physics.js';
import { G } from '../gfx/materials.js';

const R = 0.3, HEIGHT = 1.62, STEP = 0.36;
const RUN = 5.7, WALK = 2.3, ACCEL = 42, AIR_ACCEL = 20, GRAV_UP = 27, GRAV_DOWN = 40, JUMP_V = 9.4;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3(0, -1, 0), _v = new THREE.Vector3(), _w = new THREE.Vector3();
const PROBES = [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]];

export class Controller {
  constructor(physics, character, fx) {
    this.physics = physics; this.char = character; this.fx = fx;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.yaw = Math.PI / 2;
    this.grounded = false; this.ground = null; this.surf = SURF.grass; this.coyote = 0; this.buffer = 0; this.airTime = 0;
    this.climb = null; this.climbCool = 0; this.balance = null; this.pushing = null; this.pushDir = new THREE.Vector3();
    this.cast = -1; this.castFired = false; this.act = -1; this.actFn = null; this.actFired = false;
    this.locked = false; this.auto = null;
    this.checkpoint = { pos: new THREE.Vector3(), yaw: Math.PI / 2 };
    this.respawn = -1; this.fade = 0;
    this.visY = 0; this.prevVel = new THREE.Vector3(); this.accel = new THREE.Vector3(); this.yawRate = 0; this.lastPhase = 0;
    this.wantDir = new THREE.Vector3(); this.touched = [];
    this.zones = { climbs: [], narrow: [], checkpoints: [] };
    this.waterAt = () => -1e9; this.killY = () => -40;
    this.on = { step: null, jump: null, land: null, cast: null, splash: null, respawn: null };
    this.speedScale = 1;
  }

  teleport(x, y, z, yaw = this.yaw) {
    this.pos.set(x, y, z); this.vel.set(0, 0, 0); this.yaw = yaw; this.visY = y; this.climb = null; this.grounded = false;
    this.char.root.position.copy(this.pos); this.char.root.rotation.y = yaw;
    this.char.tails.forEach((c) => (c.init = false)); this.char.pony.init = false;
  }
  setCheckpoint(pos, yaw = Math.PI / 2) { this.checkpoint.pos.copy(pos); this.checkpoint.yaw = yaw; }
  startCast() { if (this.cast < 0 && this.act < 0 && !this.climb) { this.cast = 0; this.castFired = false; return true; } return false; }
  startAct(fn) { if (this.act < 0 && this.cast < 0) { this.act = 0; this.actFn = fn; this.actFired = false; return true; } return false; }
  die() { if (this.respawn < 0) this.respawn = 0; }

  /** input: Input, basis: { right: Vector3, fwd: Vector3 } (camera-relative ground axes) */
  update(dt, input, basis) {
    const pos = this.pos, vel = this.vel, ph = this.physics;
    // --- respawn sequence
    if (this.respawn >= 0) {
      const before = this.respawn; this.respawn += dt;
      this.fade = this.respawn < 0.45 ? this.respawn / 0.45 : Math.max(0, 1 - (this.respawn - 0.6) / 0.5);
      if (before < 0.5 && this.respawn >= 0.5) { this.teleport(this.checkpoint.pos.x, this.checkpoint.pos.y + 0.05, this.checkpoint.pos.z, this.checkpoint.yaw); if (this.on.respawn) this.on.respawn(); }
      if (this.respawn > 1.1) { this.respawn = -1; this.fade = 0; }
      if (this.respawn >= 0 && this.respawn < 0.5) { this._animate(dt, 0); return; }
    }
    // --- carried by moving ground
    if (this.grounded && this.ground && this.ground.dynamic) {
      const y0 = pos.y; pos.applyMatrix4(this.ground.delta);
      if (pos.y < y0 - 0.5) pos.y = y0;
    }
    // --- input
    let mx = 0, my = 0, jumpP = false, jumpH = false, walk = false;
    if (!this.locked && this.respawn < 0) { mx = input.move.x; my = input.move.y; jumpP = input.pressed.jump; jumpH = input.held.jump; walk = input.held.walk; }
    if (this.auto) { const a = this.auto; _v.set(a.x - pos.x, 0, a.z - pos.z); const l = _v.length(); if (l < 0.25) { this.auto = null; if (a.done) a.done(); } else { _v.multiplyScalar((a.speed || 0.6) / l); mx = _v.dot(basis.right); my = _v.dot(basis.fwd); } }
    const want = this.wantDir.set(0, 0, 0).addScaledVector(basis.right, mx).addScaledVector(basis.fwd, my);
    const mag = Math.min(1, want.length());
    if (mag > 1e-3) want.normalize();
    this.buffer = jumpP ? 0.13 : this.buffer - dt;
    this.climbCool -= dt;

    // --- timed actions
    if (this.cast >= 0) {
      this.cast += dt / 0.95;
      if (!this.castFired && this.cast > 0.36) { this.castFired = true; if (this.on.cast) this.on.cast(); }
      if (this.cast >= 1) this.cast = -1;
    }
    if (this.act >= 0) {
      this.act += dt / 0.7;
      if (!this.actFired && this.act > 0.42) { this.actFired = true; if (this.actFn) this.actFn(); }
      if (this.act >= 1) this.act = -1;
    }

    if (this.climb) this._climb(dt, mx, my, want, mag);
    else this._walk(dt, want, mag, jumpH, walk);

    // --- world limits
    const wy = this.waterAt(pos.x, pos.z);
    if (wy > pos.y + 0.05 && this.respawn < 0) {
      if (wy - pos.y > 1.05) { this.fx.splash(_v.set(pos.x, wy, pos.z), 26); if (this.on.splash) this.on.splash(1); this.die(); }
      else if (Math.hypot(vel.x, vel.z) > 1.5 && Math.random() < dt * 14) { this.fx.splash(_v.set(pos.x, wy, pos.z), 3); }
      this.inWater = wy - pos.y;
    } else this.inWater = 0;
    if (pos.y < this.killY(pos.x, pos.z) && this.respawn < 0) this.die();
    for (const c of this.zones.checkpoints) {
      if (c !== this._cp && Math.abs(pos.x - c.pos.x) < c.r && Math.abs(pos.z - c.pos.z) < c.r + 2 && Math.abs(pos.y - c.pos.y) < 2.5 && this.grounded) { this._cp = c; this.setCheckpoint(c.pos, c.yaw ?? Math.PI / 2); }
    }
    this._animate(dt, mag);
  }

  _walk(dt, want, mag, jumpH, walk) {
    const pos = this.pos, vel = this.vel, ph = this.physics;
    // balance beams
    this.balance = null;
    if (this.grounded) for (const n of this.zones.narrow) {
      _v.subVectors(n.b, n.a); const L2 = _v.lengthSq();
      const t = clamp(_w.subVectors(pos, n.a).dot(_v) / L2, 0, 1);
      _w.copy(n.a).addScaledVector(_v, t);
      if (Math.hypot(pos.x - _w.x, pos.z - _w.z) < n.r && Math.abs(pos.y - _w.y) < 0.8) { this.balance = { n, c: _w.clone(), dir: _v.clone().normalize() }; break; }
    }
    let maxSpeed = (walk ? WALK : RUN) * this.speedScale;
    if (this.balance) maxSpeed = Math.min(maxSpeed, 2.5);
    if (this.cast >= 0) maxSpeed *= 0.25;
    if (this.act >= 0) maxSpeed *= 0.1;
    if (this.inWater > 0.25) maxSpeed *= 0.62;
    if (this.pushing) maxSpeed = Math.min(maxSpeed, 1.5);
    const tvx = want.x * maxSpeed * mag, tvz = want.z * maxSpeed * mag;
    const acc = (this.grounded ? ACCEL : AIR_ACCEL) * dt;
    const dvx = tvx - vel.x, dvz = tvz - vel.z, dl = Math.hypot(dvx, dvz);
    if (dl <= acc || dl < 1e-6) { vel.x = tvx; vel.z = tvz; } else { vel.x += dvx / dl * acc; vel.z += dvz / dl * acc; }
    if (this.balance && mag > 0.05) { // gentle assist toward the centre line
      const b = this.balance; const lx = b.c.x - pos.x, lz = b.c.z - pos.z;
      vel.x += lx * 5 * dt * 4; vel.z += lz * 5 * dt * 4;
    }
    // jump
    this.coyote = this.grounded ? 0.11 : this.coyote - dt;
    if (this.buffer > 0 && this.coyote > 0 && this.cast < 0) {
      vel.y = JUMP_V; this.grounded = false; this.coyote = 0; this.buffer = 0; this.ground = null;
      if (this.on.jump) this.on.jump(this.surf);
      this.fx.dust(pos, this.surf === SURF.grass ? 0xb8c890 : 0xc9b08a, 4, 0.3, 0.5, 0.25);
    }
    if (!this.grounded) {
      let g = vel.y > 0 ? GRAV_UP : GRAV_DOWN;
      if (vel.y > 2 && !jumpH) g *= 2.4;
      vel.y = Math.max(vel.y - g * dt, -34);
      this.airTime += dt;
    }
    // integrate in substeps
    const steps = Math.max(1, Math.ceil((vel.length() * dt) / 0.18));
    const sdt = dt / steps;
    this.touched.length = 0;
    let landedV = 0;
    for (let s = 0; s < steps; s++) {
      pos.x += vel.x * sdt; pos.z += vel.z * sdt; if (!this.grounded) pos.y += vel.y * sdt;
      // body capsule (floats above step height)
      _a.set(pos.x, pos.y + STEP + R, pos.z); _b.set(pos.x, pos.y + HEIGHT - R, pos.z);
      const ax = _a.x, ay = _a.y, az = _a.z;
      ph.resolveCapsule(_a, _b, R, this.touched);
      const cx = _a.x - ax, cy = _a.y - ay, cz = _a.z - az;
      pos.x += cx; pos.z += cz;
      if (cy < -1e-4 && vel.y > 0) { vel.y = 0; pos.y += cy; }
      else if (cy > 1e-4 && !this.grounded) { pos.y += cy; if (vel.y < 0 && cy > Math.hypot(cx, cz) * 0.8) vel.y = Math.max(vel.y, -2); }
      const cl = Math.hypot(cx, cz);
      if (cl > 1e-5) { const nx = cx / cl, nz = cz / cl, vn = vel.x * nx + vel.z * nz; if (vn < 0) { vel.x -= nx * vn; vel.z -= nz * vn; } }
      // ground probes
      const up = this.grounded ? STEP : (vel.y <= 0.5 ? 0.12 : 0.02), down = this.grounded ? 0.34 : (vel.y <= 0 ? 0.03 : -0.02);
      let best = null;
      if (this.grounded || vel.y <= 0.5) for (const [ox, oz] of PROBES) {
        _o.set(pos.x + ox, pos.y + 0.75, pos.z + oz);
        const h = ph.raycast(_o, _d, 0.75 + down + 0.001);
        if (!h || h.normal.y < 0.58) continue;
        if (h.point.y > pos.y + up) continue;
        if (!best || h.point.y > best.point.y) best = h;
      }
      if (best) {
        if (!this.grounded) { landedV = Math.max(landedV, -vel.y); }
        pos.y = best.point.y; vel.y = 0; this.grounded = true; this.ground = best.collider; this.surf = best.surf;
      } else if (this.grounded) { this.grounded = false; this.ground = null; this.airTime = 0; vel.y = Math.min(vel.y, 0); }
    }
    if (landedV > 0) {
      if (this.airTime > 0.12) {
        this.landed = landedV; if (this.on.land) this.on.land(landedV, this.surf);
        if (landedV > 5) this.fx.dust(pos, this.surf === SURF.grass ? 0xb8c890 : this.surf === SURF.stone ? 0xbdb6a8 : 0xc9b08a, 7, 0.4, 0.7, 0.3);
      }
      this.airTime = 0;
    }
    // pushing
    this.pushing = null;
    if (this.grounded && mag > 0.3) for (const c of this.touched) { if (c.pushable) { this.pushing = c; this.pushDir.copy(want); break; } }
    // facing
    const sp = Math.hypot(vel.x, vel.z);
    const prevYaw = this.yaw;
    if (mag > 0.05 && sp > 0.2) this.yaw = dampAngle(this.yaw, Math.atan2(vel.x, vel.z), this.grounded ? 13 : 7, dt);
    else if (mag > 0.05) this.yaw = dampAngle(this.yaw, Math.atan2(want.x, want.z), 10, dt);
    let dy = this.yaw - prevYaw; if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2;
    this.yawRate = damp(this.yawRate, dy / Math.max(dt, 1e-4), 10, dt);
    // climb entry
    if (this.climbCool <= 0 && mag > 0.3) for (const c of this.zones.climbs) {
      const rx = pos.x - c.x, rz = pos.z - c.z;
      const dist = rx * c.nx + rz * c.nz, lat = rx * -c.nz + rz * c.nx;
      if (dist > -0.2 && dist < 0.75 && Math.abs(lat) < c.w * 0.5 && pos.y > c.y0 - 0.4 && pos.y < c.y1 - 0.6 && want.x * -c.nx + want.z * -c.nz > 0.5) {
        this.climb = c; vel.set(0, 0, 0); this.grounded = false; this.ground = null; break;
      }
    }
  }

  _climb(dt, mx, my, want, mag) {
    const c = this.climb, pos = this.pos;
    const into = mag * (want.x * -c.nx + want.z * -c.nz);
    let v = Math.abs(my) > 0.2 ? my : (into > 0.3 ? into : 0);
    const latIn = mag * (want.x * -c.nz + want.z * c.nx);
    const rx = pos.x - c.x, rz = pos.z - c.z;
    let lat = clamp(rx * -c.nz + rz * c.nx + latIn * 1.3 * dt, -c.w * 0.5 + 0.2, c.w * 0.5 - 0.2);
    pos.y += v * 2.3 * dt;
    const off = 0.4;
    const tx = c.x + c.nx * off - c.nz * lat, tz = c.z + c.nz * off + c.nx * lat;
    pos.x = damp(pos.x, tx, 14, dt); pos.z = damp(pos.z, tz, 14, dt);
    this.yaw = dampAngle(this.yaw, Math.atan2(-c.nx, -c.nz), 12, dt);
    this.climbV = v; this.climbH = latIn; this.yawRate = 0;
    this.vel.set(0, v * 2.3, 0);
    if (this.buffer > 0) { // leap off
      this.vel.set(c.nx * 3.6, 7.2, c.nz * 3.6); this.climb = null; this.climbCool = 0.35; this.buffer = 0; this.airTime = 0.2;
      if (this.on.jump) this.on.jump(SURF.grass);
      return;
    }
    if (pos.y >= c.y1 - 0.75 && v > 0) { // top-out onto the ledge
      this.climb = null; this.climbCool = 0.5;
      pos.y = c.y1 + 0.05; pos.x = c.x - c.nx * 0.45 - c.nz * lat; pos.z = c.z - c.nz * 0.45 + c.nx * lat;
      this.vel.set(-c.nx * 2.5, 2.5, -c.nz * 2.5); this.airTime = 0;
      return;
    }
    if (pos.y <= c.y0 && v < 0) { this.climb = null; this.climbCool = 0.4; pos.y = c.y0; }
  }

  _animate(dt, mag) {
    const ch = this.char, pos = this.pos, vel = this.vel;
    // smooth visual height over steps
    this.visY = this.grounded ? damp(this.visY, pos.y, 26, dt) : pos.y;
    if (Math.abs(this.visY - pos.y) > 0.6) this.visY = pos.y;
    ch.root.position.set(pos.x, this.visY, pos.z);
    ch.root.rotation.y = this.yaw;
    // local-space acceleration for secondary motion
    _v.subVectors(vel, this.prevVel).divideScalar(Math.max(dt, 1e-4)); this.prevVel.copy(vel);
    const s = Math.sin(-this.yaw), c = Math.cos(-this.yaw);
    this.accel.set(damp(this.accel.x, _v.x * c + _v.z * s, 10, dt), 0, damp(this.accel.z, -_v.x * s + _v.z * c, 10, dt));
    const sp = Math.hypot(vel.x, vel.z);
    const st = this._st || (this._st = { accel: this.accel });
    st.speed = sp; st.velY = vel.y; st.grounded = this.grounded; st.climbing = !!this.climb; st.climbV = this.climbV || 0; st.climbH = this.climbH || 0;
    st.balance = !!this.balance; st.pushing = !!this.pushing; st.cast = this.cast; st.act = this.act; st.yawRate = this.yawRate;
    st.landed = this.landed || 0; st.floorY = this.grounded ? this.visY : -1e9; st.windScale = this.windScale ?? 1;
    this.landed = 0;
    ch.update(dt, st);
    // footsteps from the gait phase
    if (this.grounded && sp > 0.6 && !this.climb) {
      const p = ch.phase, lp = this.lastPhase;
      if ((lp < 0.5 && p >= 0.5) || (p < lp)) {
        if (this.on.step) this.on.step(this.inWater > 0.05 ? SURF.water : this.surf, sp);
        if (sp > 4 && (this.surf === SURF.dirt || this.surf === SURF.stone) && Math.random() < 0.6) this.fx.dust(pos, this.surf === SURF.dirt ? 0xc9b08a : 0xbdb6a8, 1, 0.2, 0.4, 0.16);
      }
      this.lastPhase = p;
    }
    if (this.climb && Math.abs(this.climbV) > 0.1) {
      const p = Math.floor(ch.climbPhase / Math.PI);
      if (p !== this._lastClimb) { this._lastClimb = p; if (this.on.step) this.on.step(SURF.grass, 2); }
    }
    G.uPlayerPos.value.set(pos.x, this.visY, pos.z);
  }
}
