// Stylised water: flow-mapped ripples, fresnel sky reflection, sun glitter,
// depth-tinted body colour and soft shoreline foam. Depth is baked per vertex from
// the terrain so shorelines appear wherever the ground rises through the surface.
import * as THREE from 'three';
import { G, ATMO_GLSL, TEX } from './materials.js';

const W_VERT = /* glsl */ `
attribute float aDepth; attribute vec2 aFlow;
varying vec3 vWPos; varying float vDepth; varying vec2 vFlow;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWPos = wp.xyz; vDepth = aDepth; vFlow = aFlow;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const W_FRAG = /* glsl */ `
varying vec3 vWPos; varying float vDepth; varying vec2 vFlow;
uniform sampler2D uNoiseTex; uniform sampler2D uWaterN; uniform float uTime;
uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uReflLo; uniform vec3 uReflHi; uniform vec3 uSunColor; uniform vec3 uEmissive;
uniform float uClarity; uniform float uFoam; uniform float uSpec;
${ATMO_GLSL}
void main(){
  if (vDepth < -0.02) discard;
  vec2 base = vWPos.xz * 0.21;
  float ph1 = fract(uTime * 0.22), ph2 = fract(uTime * 0.22 + 0.5);
  vec2 f = vFlow * 1.1;
  vec3 na = texture2D(uWaterN, base - f * ph1).xyz * 2.0 - 1.0;
  vec3 nb = texture2D(uWaterN, base * 1.13 + 0.37 - f * ph2).xyz * 2.0 - 1.0;
  vec3 nc = texture2D(uWaterN, base * 2.9 + uTime * vec2(0.021, 0.017)).xyz * 2.0 - 1.0;
  vec2 nn = mix(na.xy, nb.xy, abs(1.0 - 2.0 * ph1)) + nc.xy * 0.45;
  vec3 N = normalize(vec3(nn.x, 2.6, nn.y));
  vec3 V = normalize(cameraPosition - vWPos);
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  vec3 refl = mix(uReflLo, uReflHi, smoothstep(0.0, 0.6, R.y));
  float sd = max(dot(R, uSunDir), 0.0);
  float spec = (pow(sd, 260.0) * 9.0 + pow(sd, 24.0) * 0.35) * uSpec;
  float d = max(vDepth, 0.0);
  vec3 body = mix(uShallow, uDeep, 1.0 - exp(-d * 1.3));
  float ca = texture2D(uNoiseTex, base * 0.9 + nn * 0.12 + uTime * 0.013).a;
  float ca2 = texture2D(uNoiseTex, base * 1.3 - nn * 0.1 - uTime * 0.011 + 0.4).a;
  body += uShallow * pow(ca * ca2, 3.0) * 2.4 * exp(-d * 1.6);
  float alpha = mix(0.18, 0.93, 1.0 - exp(-d * uClarity));
  float foamN = texture2D(uNoiseTex, base * 2.3 - f * uTime * 0.22).g;
  float foam = smoothstep(0.09, 0.0, d - foamN * 0.1) * uFoam * (0.25 + 0.6 * foamN);
  foam += smoothstep(0.62, 0.8, foamN + length(vFlow) * 0.22 - 0.25) * 0.5 * uFoam * smoothstep(0.5, 1.5, length(vFlow));
  vec3 col = mix(body, refl, fres * 0.85) + spec * uSunColor + uEmissive * (0.6 + 0.4 * ca);
  col = mix(col, vec3(0.85, 0.95, 1.0) * (0.45 + 0.45 * dot(uSunColor, vec3(0.33))), clamp(foam, 0.0, 1.0) * 0.85);
  alpha = clamp(max(alpha, max(foam, fres * 0.9)), 0.0, 1.0) * smoothstep(-0.02, 0.04, vDepth);
  gl_FragColor = vec4(applyAtmo(col, vWPos), alpha);
}`;

/**
 * o: { x0, x1, z0, z1, y, step, depthFn(x,z), flowFn(x,z)->[fx,fz], shallow, deep, reflLo, reflHi, emissive, clarity, foam, spec }
 */
export function makeWater(o) {
  const { x0, x1, z0, z1, y, step = 0.6, depthFn, flowFn = () => [0, 0.3] } = o;
  const nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step);
  const pos = [], dep = [], flow = [], idx = [];
  const D = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz;
    const d = depthFn(x, z); D[j * (nx + 1) + i] = d;
    pos.push(x, y, z); dep.push(d);
    const f = flowFn(x, z); flow.push(f[0], f[1]);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    if (Math.max(D[a], D[b], D[c], D[d]) < -0.05) continue; // fully under terrain
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    vertexShader: W_VERT, fragmentShader: W_FRAG, transparent: true, depthWrite: false,
    uniforms: {
      uNoiseTex: G.uNoiseTex, uWaterN: { value: TEX.water.normalMap }, uTime: G.uTime, uSunDir: G.uSunDir, uSunColor: G.uSunColor,
      uFogColor: G.uFogColor, uFogSunColor: G.uFogSunColor, uFogParams: G.uFogParams,
      uShallow: { value: new THREE.Color(o.shallow ?? 0x2fb7a6) }, uDeep: { value: new THREE.Color(o.deep ?? 0x0a3a52) },
      uReflLo: { value: new THREE.Color(o.reflLo ?? 0x2c5a34) }, uReflHi: { value: new THREE.Color(o.reflHi ?? 0xbfe4ff) },
      uEmissive: { value: new THREE.Color(o.emissive ?? 0x000000) },
      uClarity: { value: o.clarity ?? 1.6 }, uFoam: { value: o.foam ?? 1 }, uSpec: { value: o.spec ?? 1 },
    },
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 5;
  return mesh;
}

const F_VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vWPos;
void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const F_FRAG = /* glsl */ `
varying vec2 vUv; varying vec3 vWPos;
uniform sampler2D uNoiseTex; uniform float uTime; uniform vec3 uColor; uniform vec3 uGlowCol; uniform float uSpeed; uniform float uLen;
${ATMO_GLSL}
void main(){
  float v = vUv.y * uLen;
  float t = uTime * uSpeed;
  float s1 = texture2D(uNoiseTex, vec2(vUv.x * 1.7, v * 0.09 - t * 0.45)).g;
  float s2 = texture2D(uNoiseTex, vec2(vUv.x * 3.7 + 0.3, v * 0.17 - t * 0.8)).r;
  float s3 = texture2D(uNoiseTex, vec2(vUv.x * 0.9 + 0.6, v * 0.04 - t * 0.28)).a;
  float streak = s1 * 0.45 + s2 * 0.4 + s3 * 0.4;
  float wob = texture2D(uNoiseTex, vec2(vUv.y * 0.7 - t * 0.05, 0.3)).r - 0.5;
  float x = vUv.x + wob * 0.12;
  float edge = smoothstep(0.02, 0.3, x) * smoothstep(0.98, 0.7, x);
  float a = smoothstep(0.38, 0.75, streak * 0.9 + edge * 0.42) * edge;
  a *= smoothstep(0.0, 0.03, vUv.y);
  float foam = smoothstep(0.86, 1.0, vUv.y) * 0.8 + smoothstep(0.72, 0.95, streak) * 0.5;
  vec3 col = uColor * (0.28 + 0.6 * streak) + foam * vec3(0.3) + uGlowCol * (0.4 + streak);
  gl_FragColor = vec4(applyAtmo(col, vWPos), clamp(a * 0.85 + foam * 0.3 * edge, 0.0, 1.0));
}`;

/** Waterfall ribbon following points (top -> bottom). widthFn(t) gives half width. */
export function makeWaterfall(points, widthFn, o = {}) {
  const n = points.length, pos = [], uv = [], idx = [];
  const side = o.side || new THREE.Vector3(1, 0, 0);
  let len = 0;
  for (let i = 1; i < n; i++) len += points[i].distanceTo(points[i - 1]);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), w = widthFn(t), p = points[i];
    for (let k = 0; k <= 6; k++) {
      const u = k / 6, bulge = Math.sin(u * Math.PI) * (o.bulge ?? 0.35) * w;
      pos.push(p.x + side.x * (u * 2 - 1) * w + (o.normal ? o.normal.x * bulge : 0), p.y, p.z + side.z * (u * 2 - 1) * w + (o.normal ? o.normal.z * bulge : bulge));
      uv.push(u, t);
    }
    if (i < n - 1) for (let k = 0; k < 6; k++) { const a = i * 7 + k; idx.push(a, a + 7, a + 1, a + 1, a + 7, a + 8); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    vertexShader: F_VERT, fragmentShader: F_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uNoiseTex: G.uNoiseTex, uTime: G.uTime, uSunDir: G.uSunDir, uFogColor: G.uFogColor, uFogSunColor: G.uFogSunColor, uFogParams: G.uFogParams,
      uColor: { value: new THREE.Color(o.color ?? 0xcfeeff) }, uGlowCol: { value: new THREE.Color(o.glow ?? 0x000000) },
      uSpeed: { value: o.speed ?? 1.2 }, uLen: { value: len },
    },
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 6;
  return mesh;
}
