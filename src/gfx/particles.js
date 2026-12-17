// Particle layers. Ambient fields are animated entirely on the GPU and wrap around
// the camera, so the air is always alive at zero CPU cost. Bursts (magic, dust,
// splashes) come from a small CPU-driven pool.
import * as THREE from 'three';
import { G } from './materials.js';
import { RNG } from '../core/util.js';

const FIELD_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime; uniform vec3 uCenter; uniform vec3 uBox; uniform float uSize; uniform float uSpeed; uniform int uMode; uniform float uScale; uniform float uAmount;
varying float vAlpha; varying float vSeed; varying float vRot;
void main(){
  vec3 p = aSeed.xyz * uBox;
  float t = uTime * uSpeed;
  float s = aSeed.w * 6.2831;
  vec3 drift;
  if (uMode == 0) {        // fireflies: wandering lissajous
    drift = vec3(sin(t * 0.7 + s) + sin(t * 0.31 + s * 2.0), sin(t * 0.53 + s * 1.7) * 0.6, cos(t * 0.61 + s * 1.3) + sin(t * 0.27 + s)) * 1.4;
  } else if (uMode == 1) { // motes: slow rise + sway
    drift = vec3(sin(t * 0.4 + s) * 0.8, t * 0.25 + sin(t * 0.9 + s) * 0.2, cos(t * 0.33 + s * 1.4) * 0.8);
  } else if (uMode == 2) { // falling leaves / petals
    drift = vec3(t * 0.5 + sin(t * 1.3 + s) * 0.9, -t * 0.7, cos(t * 1.1 + s) * 0.9);
  } else {                 // rising spores / embers
    drift = vec3(sin(t * 0.8 + s) * 0.5, t * 0.6, cos(t * 0.7 + s) * 0.5);
  }
  p = mod(p + drift - uCenter + uBox * 0.5, uBox) - uBox * 0.5 + uCenter;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = (uMode == 0) ? smoothstep(0.1, 0.9, sin(t * 1.9 + s * 5.0) * 0.5 + 0.5) : (0.55 + 0.45 * sin(t * 2.3 + s * 9.0));
  vec3 e = abs((p - uCenter) / (uBox * 0.5));
  float edge = (1.0 - smoothstep(0.75, 1.0, max(e.x, max(e.y, e.z))));
  vAlpha = tw * edge * smoothstep(1.0, 4.0, -mv.z) * step(aSeed.w, uAmount);
  vSeed = aSeed.w; vRot = t * (1.0 + aSeed.w * 2.0) + s;
  gl_PointSize = uSize * (0.5 + aSeed.w) * uScale / max(-mv.z, 0.5);
}`;
const FIELD_FRAG = /* glsl */ `
uniform vec3 uColor; uniform vec3 uColor2; uniform int uMode; uniform float uPower;
varying float vAlpha; varying float vSeed; varying float vRot;
void main(){
  vec2 q = gl_PointCoord - 0.5;
  float a;
  if (uMode == 2) {
    float c = cos(vRot), s = sin(vRot); q = mat2(c, -s, s, c) * q;
    a = smoothstep(0.5, 0.42, length(q * vec2(1.0, 2.3 + sin(vRot * 0.7))));
    gl_FragColor = vec4(mix(uColor, uColor2, vSeed) * uPower, a * vAlpha);
    return;
  }
  float r = length(q);
  a = smoothstep(0.5, 0.0, r); a = a * a + smoothstep(0.12, 0.0, r) * 1.5;
  gl_FragColor = vec4(mix(uColor, uColor2, vSeed) * uPower * a * vAlpha, 1.0);
}`;

/**
 * Ambient particle field that follows the camera.
 * o: { count, box:[x,y,z], color, color2, size, speed, mode: 'fireflies'|'motes'|'leaves'|'spores', power }
 */
export function makeField(o) {
  const n = o.count, rng = new RNG(o.seed || 7);
  const seed = new Float32Array(n * 4), pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { seed[i * 4] = rng.next(); seed[i * 4 + 1] = rng.next(); seed[i * 4 + 2] = rng.next(); seed[i * 4 + 3] = rng.next(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const mode = { fireflies: 0, motes: 1, leaves: 2, spores: 3 }[o.mode || 'motes'];
  const mat = new THREE.ShaderMaterial({
    vertexShader: FIELD_VERT, fragmentShader: FIELD_FRAG, transparent: true, depthWrite: false,
    blending: mode === 2 ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      uTime: G.uTime, uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...o.box) },
      uSize: { value: o.size ?? 0.12 }, uSpeed: { value: o.speed ?? 1 }, uMode: { value: mode }, uScale: { value: 700 }, uAmount: { value: 1 },
      uColor: { value: new THREE.Color(o.color) }, uColor2: { value: new THREE.Color(o.color2 ?? o.color) }, uPower: { value: o.power ?? 1 },
    },
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false; pts.renderOrder = 9;
  pts.userData.field = true;
  return pts;
}

const SPRITE_VERT = /* glsl */ `
attribute vec4 aData; attribute vec3 color; // size, alpha, rotation, soft
uniform float uScale;
varying vec4 vData; varying vec3 vColor;
void main(){
  vData = aData; vColor = color;
  vec4 mv = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aData.x * uScale / max(-mv.z, 0.5);
}`;
const SPRITE_FRAG = /* glsl */ `
uniform sampler2D uNoiseTex; uniform float uTime;
varying vec4 vData; varying vec3 vColor;
void main(){
  vec2 q = gl_PointCoord - 0.5; float r = length(q);
  float a = smoothstep(0.5, 0.0, r);
  if (vData.w > 0.5) { // soft mist puff
    float c = cos(vData.z), s = sin(vData.z);
    float n = texture2D(uNoiseTex, (mat2(c, -s, s, c) * q) * 0.6 + 0.5 + vData.z * 0.1).r;
    a = a * a * smoothstep(0.2, 0.75, n + a * 0.4);
  } else { a = a * a + smoothstep(0.15, 0.0, r) * 1.2; }
  gl_FragColor = vec4(vColor, a * vData.y);
}`;

/** CPU-driven sprite pool. additive=true for magic sparks, false for mist / dust. */
export class Sprites {
  constructor(max, additive = true) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.data = new Float32Array(max * 4);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max); this.grow = new Float32Array(max); this.drag = new Float32Array(max); this.grav = new Float32Array(max); this.alpha0 = new Float32Array(max);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aData', new THREE.BufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: SPRITE_VERT, fragmentShader: SPRITE_FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 700 }, uNoiseTex: G.uNoiseTex, uTime: G.uTime },
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false; this.points.renderOrder = additive ? 10 : 7;
    this.cursor = 0;
    g.setDrawRange(0, max);
  }
  /** p: { pos, vel, color, size, life, grow, drag, gravity, alpha, soft } */
  emit(p) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = p.pos.x; this.pos[i * 3 + 1] = p.pos.y; this.pos[i * 3 + 2] = p.pos.z;
    this.vel[i * 3] = p.vel ? p.vel.x : 0; this.vel[i * 3 + 1] = p.vel ? p.vel.y : 0; this.vel[i * 3 + 2] = p.vel ? p.vel.z : 0;
    this.col[i * 3] = p.color.r; this.col[i * 3 + 1] = p.color.g; this.col[i * 3 + 2] = p.color.b;
    this.life[i] = this.maxLife[i] = p.life ?? 1; this.size0[i] = p.size ?? 0.2; this.grow[i] = p.grow ?? 0;
    this.drag[i] = p.drag ?? 1; this.grav[i] = p.gravity ?? 0; this.alpha0[i] = p.alpha ?? 1;
    this.data[i * 4 + 2] = Math.random() * 6.28; this.data[i * 4 + 3] = p.soft ? 1 : 0;
  }
  update(dt) {
    const { pos, vel, life, maxLife, data } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { data[i * 4 + 1] = 0; continue; }
      life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt);
      vel[i * 3] *= k; vel[i * 3 + 1] = vel[i * 3 + 1] * k - this.grav[i] * dt; vel[i * 3 + 2] *= k;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const t = 1 - Math.max(life[i], 0) / maxLife[i];
      data[i * 4] = this.size0[i] * (1 + this.grow[i] * t);
      data[i * 4 + 1] = this.alpha0[i] * Math.min(1, t * 8) * (1 - t) * (1 - t * t);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aData.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

const _v = new THREE.Vector3(), _c = new THREE.Color();
/** High-level effect helpers built on two shared pools. */
export class FX {
  constructor(scene) {
    this.sparks = new Sprites(900, true);
    this.puffs = new Sprites(260, false);
    scene.add(this.sparks.points, this.puffs.points);
  }
  setScale(s) { this.sparks.points.material.uniforms.uScale.value = s; this.puffs.points.material.uniforms.uScale.value = s; }
  update(dt) { this.sparks.update(dt); this.puffs.update(dt); }
  burst(pos, color, n = 40, speed = 3, size = 0.22, life = 1.1, up = 0.5) {
    _c.set(color);
    for (let i = 0; i < n; i++) {
      _v.set(Math.random() - 0.5, Math.random() - 0.5 + up * 0.5, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.3 + Math.random()));
      const k = 1.5 + Math.random() * 3;
      this.sparks.emit({ pos, vel: _v, color: { r: _c.r * k, g: _c.g * k, b: _c.b * k }, size: size * (0.5 + Math.random()), life: life * (0.5 + Math.random()), drag: 2.2, gravity: -0.6, grow: -0.5 });
    }
  }
  /** Rising, swirling motes (crystal awakening, lantern glow). */
  rise(pos, color, n = 12, radius = 0.6, speed = 1.2, size = 0.14) {
    _c.set(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, r = radius * Math.sqrt(Math.random());
      const p = { x: pos.x + Math.cos(a) * r, y: pos.y + Math.random() * 0.4, z: pos.z + Math.sin(a) * r };
      _v.set(-Math.sin(a) * 0.4, speed * (0.5 + Math.random()), Math.cos(a) * 0.4);
      const k = 1.2 + Math.random() * 2.5;
      this.sparks.emit({ pos: p, vel: _v, color: { r: _c.r * k, g: _c.g * k, b: _c.b * k }, size: size * (0.5 + Math.random()), life: 1.2 + Math.random() * 1.4, drag: 0.6, grow: -0.6 });
    }
  }
  trail(pos, color, size = 0.12) {
    _c.set(color);
    _v.set((Math.random() - 0.5) * 0.4, Math.random() * 0.4, (Math.random() - 0.5) * 0.4);
    this.sparks.emit({ pos, vel: _v, color: { r: _c.r * 2, g: _c.g * 2, b: _c.b * 2 }, size: size * (0.6 + Math.random()), life: 0.5 + Math.random() * 0.5, drag: 1.5, grow: -0.8 });
  }
  dust(pos, color = 0xc9b08a, n = 6, spread = 0.5, size = 0.7, alpha = 0.35) {
    _c.set(color);
    for (let i = 0; i < n; i++) {
      _v.set((Math.random() - 0.5) * spread * 3, 0.3 + Math.random() * 0.7, (Math.random() - 0.5) * spread * 3);
      const p = { x: pos.x + (Math.random() - 0.5) * spread, y: pos.y + 0.05, z: pos.z + (Math.random() - 0.5) * spread };
      this.puffs.emit({ pos: p, vel: _v, color: _c, size: size * (0.6 + Math.random() * 0.8), life: 0.7 + Math.random() * 0.6, drag: 2.5, grow: 1.6, alpha, soft: true });
    }
  }
  mist(pos, color, size = 3, alpha = 0.16, life = 4, vel = null) {
    _c.set(color);
    this.puffs.emit({ pos, vel: vel || _v.set((Math.random() - 0.5) * 0.3, 0.15 + Math.random() * 0.2, (Math.random() - 0.5) * 0.3), color: _c, size: size * (0.7 + Math.random() * 0.6), life: life * (0.7 + Math.random() * 0.6), drag: 0.3, grow: 0.8, alpha, soft: true });
  }
  splash(pos, n = 14) {
    for (let i = 0; i < n; i++) {
      _v.set((Math.random() - 0.5) * 2.4, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 2.4);
      this.sparks.emit({ pos, vel: _v, color: { r: 0.7, g: 0.85, b: 1.0 }, size: 0.08 + Math.random() * 0.1, life: 0.5 + Math.random() * 0.4, drag: 0.5, gravity: 9, grow: -0.3 });
    }
    this.dust(pos, 0xdff4ff, 4, 0.4, 0.8, 0.3);
  }
}
