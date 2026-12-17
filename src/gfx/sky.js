// Painted sky dome with drifting clouds + image-based lighting environments.
import * as THREE from 'three';
import { G } from './materials.js';

const VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0);
  gl_Position = p.xyww;
}`;

const FRAG = /* glsl */ `
varying vec3 vDir;
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunDir; uniform vec3 uSkySun;
uniform float uCloud; uniform float uTime; uniform sampler2D uNoiseTex; uniform float uSunDisc;
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55));
  col = mix(col, uGround, smoothstep(0.0, -0.25, h));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSkySun * (pow(sd, 6.0) * 0.35 + pow(sd, 40.0) * 0.6);
  col += uSkySun * smoothstep(0.9993, 0.9997, sd) * 12.0 * uSunDisc;
  if (uCloud > 0.0 && h > -0.02) {
    vec2 uv = d.xz / (h + 0.22);
    float t = uTime * 0.0035;
    float n = texture2D(uNoiseTex, uv * 0.11 + vec2(t, t * 0.3)).r * 0.62 + texture2D(uNoiseTex, uv * 0.37 - vec2(t * 1.6, 0.0)).g * 0.38;
    float n2 = texture2D(uNoiseTex, uv * 0.11 + vec2(t, t * 0.3) + uSunDir.xz * 0.02).r;
    float dens = smoothstep(0.52 - uCloud * 0.2, 0.78, n);
    float lit = clamp((n - n2) * 6.0 + 0.55, 0.0, 1.0);
    vec3 cc = mix(uHorizon * 0.75 + uZenith * 0.2, vec3(1.0, 0.97, 0.9) * (1.0 + sd * 1.2), lit);
    cc += uSkySun * pow(sd, 10.0) * (1.0 - dens) * 1.4;
    col = mix(col, cc, dens * smoothstep(-0.02, 0.16, h) * 0.92);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export function makeSkyMaterial(p = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true,
    uniforms: {
      uZenith: { value: new THREE.Color(p.zenith ?? 0x2f6fd0) },
      uHorizon: { value: new THREE.Color(p.horizon ?? 0xbfe0f0) },
      uGround: { value: new THREE.Color(p.ground ?? 0x2a4a22) },
      uSkySun: { value: new THREE.Color(p.sun ?? 0xffe2b0) },
      uSunDir: p.sunDir ? { value: p.sunDir } : G.uSunDir,
      uCloud: { value: p.cloud ?? 0.6 },
      uSunDisc: { value: p.disc ?? 1 },
      uTime: G.uTime,
      uNoiseTex: G.uNoiseTex,
    },
  });
}

export class Sky {
  constructor(scene) {
    this.material = makeSkyMaterial();
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.material.depthFunc = THREE.LessEqualDepth;
    scene.add(this.mesh);
  }
}

/** Bakes a prefiltered environment map from a sky description (optionally with warm/cool accent lights). */
export function bakeEnvironment(renderer, p) {
  const scene = new THREE.Scene();
  const mat = makeSkyMaterial({ ...p, disc: 0, sunDir: (p.sunDir || G.uSunDir.value).clone() });
  mat.depthFunc = THREE.LessEqualDepth;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), mat);
  dome.frustumCulled = false;
  scene.add(dome);
  for (const a of p.accents || []) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(a.size, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(a.color).multiplyScalar(a.power) }));
    m.position.set(...a.pos);
    scene.add(m);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.02, 0.1, 100);
  pmrem.dispose(); mat.dispose(); dome.geometry.dispose();
  return rt.texture;
}
