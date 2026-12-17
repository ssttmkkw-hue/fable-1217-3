// The World owns the lighting rig, the per-environment "mood" (light, fog, sky, grade)
// and blends between moods as the hero travels. It also manages a small pool of
// point lights that hop between the nearest glowing props.
import * as THREE from 'three';
import { G } from '../gfx/materials.js';
import { Sky, bakeEnvironment } from '../gfx/sky.js';
import { lerp, smooth, clamp, damp } from '../core/util.js';

const SUN_DAY = [-0.45, 0.72, -0.53];
export const MOODS = {
  forest: {
    sun: [1.0, 0.84, 0.58], sunI: 3.7, sunDir: SUN_DAY, hemiSky: [0.46, 0.66, 0.82], hemiGround: [0.20, 0.26, 0.08], hemiI: 0.95, fill: [0.85, 0.80, 0.55], fillI: 0.75,
    fog: [0.30, 0.56, 0.55], fogSun: [1.0, 0.86, 0.50], fogP: [0.0105, 0.07, 0, 0.88],
    zenith: [0.10, 0.30, 0.72], horizon: [0.62, 0.85, 0.90], ground: [0.08, 0.18, 0.07], skySun: [1.0, 0.85, 0.6], cloud: 0.55,
    env: 'forest', envI: 0.8, exposure: 1.0, saturation: 1.14, contrast: 1.05, vignette: 0.5, shadowTint: [0.0, 0.012, 0.03], highTint: [0.03, 0.018, -0.01],
    bloom: 0.85, bloomThreshold: 1.0, rim: [0.55, 0.75, 0.5], wind: 0.22, shafts: 1.0, ao: 2.6, glow: 1.0,
  },
  castle: {
    sun: [1.0, 0.80, 0.54], sunI: 4.0, sunDir: SUN_DAY, hemiSky: [0.55, 0.68, 0.85], hemiGround: [0.22, 0.20, 0.14], hemiI: 0.9, fill: [0.6, 0.7, 0.9], fillI: 0.5,
    fog: [0.52, 0.66, 0.74], fogSun: [1.0, 0.84, 0.56], fogP: [0.011, 0.04, 3, 0.85],
    zenith: [0.12, 0.32, 0.74], horizon: [0.70, 0.86, 0.92], ground: [0.16, 0.2, 0.12], skySun: [1.0, 0.84, 0.6], cloud: 0.65,
    env: 'forest', envI: 0.85, exposure: 1.0, saturation: 1.1, contrast: 1.06, vignette: 0.5, shadowTint: [0.0, 0.01, 0.035], highTint: [0.035, 0.02, -0.01],
    bloom: 0.8, bloomThreshold: 1.0, rim: [0.7, 0.75, 0.6], wind: 0.25, shafts: 1.0, ao: 2.8, glow: 1.0,
  },
  hall: {
    sun: [1.0, 0.78, 0.5], sunI: 5.2, sunDir: [-0.2, 0.62, -0.76], hemiSky: [0.34, 0.36, 0.48], hemiGround: [0.24, 0.16, 0.10], hemiI: 0.42, fill: [0.75, 0.6, 0.5], fillI: 0.42,
    fog: [0.26, 0.20, 0.17], fogSun: [1.0, 0.75, 0.45], fogP: [0.017, 0.02, 3, 0.8],
    zenith: [0.12, 0.32, 0.74], horizon: [0.70, 0.86, 0.92], ground: [0.16, 0.2, 0.12], skySun: [1.0, 0.84, 0.6], cloud: 0.65,
    env: 'hall', envI: 0.75, exposure: 1.12, saturation: 1.1, contrast: 1.08, vignette: 0.62, shadowTint: [0.01, 0.0, 0.03], highTint: [0.04, 0.02, -0.015],
    bloom: 1.0, bloomThreshold: 0.95, rim: [0.9, 0.7, 0.45], wind: 0.08, shafts: 1.0, ao: 3.2, glow: 1.0,
  },
  cave: {
    sun: [0.42, 0.62, 1.0], sunI: 1.1, sunDir: [-0.12, 0.95, -0.28], hemiSky: [0.14, 0.24, 0.52], hemiGround: [0.14, 0.07, 0.26], hemiI: 0.75, fill: [0.35, 0.45, 0.85], fillI: 0.42,
    fog: [0.035, 0.07, 0.17], fogSun: [0.16, 0.34, 0.6], fogP: [0.03, 0.05, -18, 0.93],
    zenith: [0.01, 0.02, 0.06], horizon: [0.03, 0.06, 0.14], ground: [0.01, 0.02, 0.05], skySun: [0.1, 0.2, 0.4], cloud: 0.0,
    env: 'cave', envI: 1.0, exposure: 1.2, saturation: 1.2, contrast: 1.06, vignette: 0.66, shadowTint: [0.0, 0.01, 0.045], highTint: [0.02, 0.01, 0.01],
    bloom: 1.25, bloomThreshold: 0.85, rim: [0.3, 0.6, 1.0], wind: 0.05, shafts: 1.0, ao: 3.0, glow: 1.0,
  },
};
const NUM = ['sunI', 'hemiI', 'fillI', 'cloud', 'envI', 'exposure', 'saturation', 'contrast', 'vignette', 'bloom', 'bloomThreshold', 'wind', 'shafts', 'ao', 'glow'];
const VEC = ['sun', 'sunDir', 'hemiSky', 'hemiGround', 'fill', 'fog', 'fogSun', 'fogP', 'zenith', 'horizon', 'ground', 'skySun', 'shadowTint', 'highTint', 'rim'];

function blendMoods(out, a, b, t) {
  for (const k of NUM) out[k] = lerp(a[k], b[k], t);
  for (const k of VEC) { const o = out[k] || (out[k] = []); for (let i = 0; i < a[k].length; i++) o[i] = lerp(a[k][i], b[k][i], t); }
  out.env = t < 0.5 ? a.env : b.env;
  return out;
}

const POOL = 6;

export class World {
  constructor(gfx, physics, fx) {
    this.gfx = gfx; this.physics = physics; this.fx = fx;
    this.scene = gfx.scene;
    this.stages = [];
    this.mood = blendMoods({}, MOODS.forest, MOODS.forest, 0);
    this.moodFn = () => ['forest', 'forest', 0];
    this.time = 0;
    const scene = this.scene;
    this.sky = new Sky(scene);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const sh = this.sun.shadow;
    sh.mapSize.set(gfx.q.shadow, gfx.q.shadow);
    this.shadowSize = 38;
    const c = sh.camera; c.left = -this.shadowSize; c.right = this.shadowSize; c.top = this.shadowSize; c.bottom = -this.shadowSize; c.near = 1; c.far = 190; c.updateProjectionMatrix();
    sh.bias = -0.0005; sh.normalBias = 0.06; sh.radius = 2.6;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.hemi);
    this.fill = new THREE.DirectionalLight(0xffffff, 0.5);
    scene.add(this.fill, this.fill.target);
    this.pool = [];
    for (let i = 0; i < POOL; i++) { const l = new THREE.PointLight(0xffffff, 0, 10, 1.6); l.userData = { src: null, k: 0 }; scene.add(l); this.pool.push(l); }
    // image based lighting for the three environments
    const r = gfx.renderer;
    this.envs = {
      forest: bakeEnvironment(r, { zenith: 0x3a78d8, horizon: 0xcfe8f0, ground: 0x1c3a14, sun: 0xffe0a8, cloud: 0.5 }),
      hall: bakeEnvironment(r, { zenith: 0x2a2630, horizon: 0x5a4a3c, ground: 0x2a1c12, sun: 0xffc880, cloud: 0, sunDir: new THREE.Vector3(-0.2, 0.5, -0.8).normalize(), accents: [{ pos: [-3, 4, -8], size: 2.5, color: 0xffd9a0, power: 6 }, { pos: [4, 4, -8], size: 2.5, color: 0xa0c8ff, power: 4 }] }),
      cave: bakeEnvironment(r, { zenith: 0x0a1230, horizon: 0x101c40, ground: 0x0c0818, sun: 0x3060a0, cloud: 0, sunDir: new THREE.Vector3(0, 1, 0), accents: [{ pos: [-5, 2, -7], size: 2.2, color: 0x40b0ff, power: 7 }, { pos: [6, 5, -6], size: 2.6, color: 0x9060ff, power: 6 }, { pos: [0, -3, 4], size: 2, color: 0x5a48e0, power: 2 }, { pos: [1, 7, -3], size: 1, color: 0xffb040, power: 1.2 }, { pos: [3, 8, 2], size: 3, color: 0x30ffe0, power: 2 }] }),
    };
    scene.environment = this.envs.forest;
    this._env = 'forest';
    this._tmp = new THREE.Vector3();
  }

  addStage(stage, visFrom, visTo) {
    stage.visFrom = visFrom; stage.visTo = visTo;
    this.stages.push(stage);
    this.scene.add(stage.group);
    if (stage.collider) this.physics.addStatic(stage.collider);
    for (const f of stage.fields) { stage.group.add(f); }
    return stage;
  }

  /** ctx: { focus: Vector3 (hero), camera, fx, ... } */
  update(dt, ctx) {
    this.time += dt;
    const focus = ctx.focus;
    // --- mood
    const [a, b, t] = this.moodFn(focus);
    const m = blendMoods(this.mood, MOODS[a], MOODS[b], t);
    const sd = this._tmp.set(m.sunDir[0], m.sunDir[1], m.sunDir[2]).normalize();
    G.uSunDir.value.copy(sd);
    G.uSunColor.value.setRGB(m.sun[0] * m.sunI * 0.3, m.sun[1] * m.sunI * 0.3, m.sun[2] * m.sunI * 0.3);
    G.uFogColor.value.fromArray(m.fog); G.uFogSunColor.value.fromArray(m.fogSun); G.uFogParams.value.fromArray(m.fogP);
    G.uRimColor.value.fromArray(m.rim); G.uWind.value.z = m.wind; G.uGlow.value = m.glow;
    this.sun.color.fromArray(m.sun); this.sun.intensity = m.sunI;
    this.hemi.color.fromArray(m.hemiSky); this.hemi.groundColor.fromArray(m.hemiGround); this.hemi.intensity = m.hemiI;
    this.fill.color.fromArray(m.fill); this.fill.intensity = m.fillI;
    const su = this.sky.material.uniforms;
    su.uZenith.value.fromArray(m.zenith); su.uHorizon.value.fromArray(m.horizon); su.uGround.value.fromArray(m.ground); su.uSkySun.value.fromArray(m.skySun); su.uCloud.value = m.cloud;
    if (m.env !== this._env) { this._env = m.env; this.scene.environment = this.envs[m.env]; }
    this.scene.environmentIntensity = m.envI;
    this.gfx.applyMood(m);
    // --- sun shadow follows the hero, snapped to texels to avoid shimmer
    const S = this.shadowSize, texel = (2 * S) / this.sun.shadow.mapSize.x;
    const tx = Math.round(focus.x / texel) * texel, ty = Math.round(focus.y / texel) * texel, tz = Math.round((focus.z - 6) / texel) * texel;
    this.sun.target.position.set(tx, ty, tz);
    this.sun.position.set(tx + sd.x * 90, ty + sd.y * 90, tz + sd.z * 90);
    this.sun.target.updateMatrixWorld();
    const cam = ctx.camera;
    this.fill.target.position.copy(focus);
    this.fill.position.copy(focus).add(this._tmp.set(cam.position.x - focus.x, 6, cam.position.z - focus.z).normalize().multiplyScalar(30));
    this.fill.target.updateMatrixWorld();
    // --- stages
    const pscale = this.gfx.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
    this.fx.setScale(pscale);
    for (const s of this.stages) {
      const vis = focus.x > s.visFrom && focus.x < s.visTo;
      s.group.visible = vis;
      if (!vis) continue;
      for (const f of s.fields) { f.material.uniforms.uCenter.value.set(focus.x, focus.y + 2.5, focus.z - 3); f.material.uniforms.uScale.value = pscale; }
      if (s.shafts) s.shafts.material.uniforms.uPower.value = m.shafts;
      for (const u of s.updaters) u(dt, this.time, ctx);
    }
    this._lights(dt, focus);
  }

  _lights(dt, focus) {
    const cands = [];
    for (const s of this.stages) {
      if (!s.group.visible) continue;
      for (const src of s.sources) {
        if (src.on <= 0.01) continue;
        const d2 = src.pos.distanceToSquared(focus);
        if (d2 > 55 * 55) continue;
        cands.push([src.intensity * src.on / (d2 + 30), src]);
      }
    }
    cands.sort((x, y) => y[0] - x[0]);
    const want = cands.slice(0, POOL).map((c) => c[1]);
    for (const l of this.pool) {
      const u = l.userData;
      const keep = u.src && want.includes(u.src);
      u.k = damp(u.k, keep ? 1 : 0, 6, dt);
      if (!keep && u.k < 0.03) {
        u.src = want.find((w) => !this.pool.some((p) => p.userData.src === w)) || null;
        u.k = 0;
        if (u.src) { l.position.copy(u.src.pos); l.color.copy(u.src.color); l.distance = u.src.distance; }
      }
      if (u.src) {
        const s = u.src;
        l.position.copy(s.pos); l.color.copy(s.color);
        const fl = s.flicker ? 1 + s.flicker * (Math.sin(this.time * 11 + s.pos.x) * 0.5 + Math.sin(this.time * 17.3 + s.pos.z) * 0.5) : 1;
        l.intensity = s.intensity * s.on * u.k * fl;
      } else l.intensity = 0;
    }
  }
}
