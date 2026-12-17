// Volumetric-looking light shafts: axis-aligned billboards with a soft gaussian
// profile and drifting dust streaks, blended additively.
import * as THREE from 'three';
import { G } from './materials.js';

const VERT = /* glsl */ `
attribute vec3 aAxis; attribute vec4 aParam; attribute vec3 aColor; // aParam: side, radius, seed, t
varying vec3 vColor; varying vec2 vUv; varying float vSeed; varying float vFade; varying vec3 vWPos;
void main(){
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
  vec3 view = normalize(cameraPosition - wp);
  vec3 axis = normalize(aAxis);
  vec3 side = cross(axis, view); float sl = length(side); side /= max(sl, 1e-4);
  wp += side * aParam.x * aParam.y;
  vFade = smoothstep(0.12, 0.55, sl);
  vColor = aColor; vUv = vec2(aParam.x, aParam.w); vSeed = aParam.z; vWPos = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const FRAG = /* glsl */ `
varying vec3 vColor; varying vec2 vUv; varying float vSeed; varying float vFade; varying vec3 vWPos;
uniform sampler2D uNoiseTex; uniform float uTime; uniform float uPower;
void main(){
  float prof = exp(-vUv.x * vUv.x * 3.6) - 0.027;
  float along = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.6, 1.0, vUv.y));
  float n = texture2D(uNoiseTex, vec2(vUv.x * 0.9 + vSeed, vUv.y * 0.12 + uTime * 0.008 + vSeed * 3.1)).r;
  float n2 = texture2D(uNoiseTex, vec2(vUv.x * 2.3 + vSeed * 2.0 - uTime * 0.006, vUv.y * 0.3)).g;
  float streak = 0.5 + 0.5 * smoothstep(0.15, 0.95, n * 0.55 + n2 * 0.6);
  float dist = length(cameraPosition - vWPos);
  float a = max(prof, 0.0) * along * streak * vFade * smoothstep(2.0, 10.0, dist);
  gl_FragColor = vec4(vColor * a * uPower, 1.0);
}`;

export class Shafts {
  constructor() { this.pos = []; this.axis = []; this.param = []; this.col = []; this.idx = []; this.n = 0; }
  /** from: top point, dir: travel direction, r0/r1 radii at top/bottom. */
  add(from, dir, len, r0, r1, color, intensity = 1) {
    const d = dir.clone().normalize(), c = new THREE.Color(color).multiplyScalar(intensity), seed = Math.random(), S = 6;
    const b = this.n;
    for (let i = 0; i <= S; i++) {
      const t = i / S, r = r0 + (r1 - r0) * t;
      for (const sd of [-1, 1]) {
        this.pos.push(from.x + d.x * len * t, from.y + d.y * len * t, from.z + d.z * len * t);
        this.axis.push(d.x, d.y, d.z); this.param.push(sd * 1.6, r, seed, t); this.col.push(c.r, c.g, c.b);
      }
      if (i < S) { const q = b + i * 2; this.idx.push(q, q + 1, q + 3, q, q + 3, q + 2); }
    }
    this.n += (S + 1) * 2;
  }
  build(power = 1) {
    if (!this.n) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aAxis', new THREE.Float32BufferAttribute(this.axis, 3));
    g.setAttribute('aParam', new THREE.Float32BufferAttribute(this.param, 4));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uNoiseTex: G.uNoiseTex, uTime: G.uTime, uPower: { value: power } },
    });
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = 8; m.frustumCulled = false;
    return m;
  }
}
