import * as THREE from 'three';

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const saturate = (x) => clamp(x, 0, 1);
export const smooth = (a, b, x) => { const t = saturate((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const TAU = Math.PI * 2;
export const remap = (x, a, b, c, d) => c + (d - c) * saturate((x - a) / (b - a));

export function dampAngle(a, b, lambda, dt) {
  let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * (1 - Math.exp(-lambda * dt));
}

/** Deterministic random generator (mulberry32). */
export class RNG {
  constructor(seed = 1) { this.s = (seed * 2654435761) >>> 0 || 1; }
  next() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a = 0, b = 1) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  sign() { return this.next() < 0.5 ? -1 : 1; }
  chance(p) { return this.next() < p; }
  gauss() { return (this.next() + this.next() + this.next() + this.next() - 2) * 0.5; }
}

// ---------------------------------------------------------------------------
// CPU gradient noise (3D Perlin) for geometry sculpting
// ---------------------------------------------------------------------------
const P = new Uint8Array(512);
(() => {
  const r = new RNG(1337);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(r.next() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
})();
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function grad(h, x, y, z) {
  const u = (h & 15) < 8 ? x : y;
  const v = (h & 15) < 4 ? y : (h & 15) === 12 || (h & 15) === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}
/** 3D Perlin noise in [-1, 1]. */
export function noise3(x, y, z) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
  x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
  const u = fade(x), v = fade(y), w = fade(z);
  const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
  return lerp(
    lerp(lerp(grad(P[AA], x, y, z), grad(P[BA], x - 1, y, z), u), lerp(grad(P[AB], x, y - 1, z), grad(P[BB], x - 1, y - 1, z), u), v),
    lerp(lerp(grad(P[AA + 1], x, y, z - 1), grad(P[BA + 1], x - 1, y, z - 1), u), lerp(grad(P[AB + 1], x, y - 1, z - 1), grad(P[BB + 1], x - 1, y - 1, z - 1), u), v),
    w
  );
}
export const noise2 = (x, y) => noise3(x, y, 0.5);
/** Fractal noise in roughly [-1, 1]. */
export function fbm3(x, y, z, oct = 4, lac = 2, gain = 0.5) {
  let a = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise3(x, y, z); n += a; x = x * lac + 13.7; y = y * lac + 7.1; z = z * lac + 3.3; a *= gain; }
  return s / n;
}
export const fbm2 = (x, y, oct = 4) => fbm3(x, y, 0.37, oct);
export function ridged3(x, y, z, oct = 4) {
  let a = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * (1 - Math.abs(noise3(x, y, z))); n += a; x = x * 2 + 5.2; y = y * 2 + 1.3; z = z * 2 + 9.1; a *= 0.5; }
  return s / n;
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
const _v = new THREE.Vector3();
const _c = new THREE.Color();

/** Ensures a geometry has a per-vertex color attribute, filled with white. */
export function ensureColor(geo, r = 1, g = 1, b = 1) {
  if (!geo.attributes.color) {
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = r; arr[i * 3 + 1] = g; arr[i * 3 + 2] = b; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  return geo;
}

/** Multiplies vertex colours by fn(position, normal) -> [r,g,b] or scalar. */
export function paint(geo, fn) {
  ensureColor(geo);
  const pos = geo.attributes.position, col = geo.attributes.color, nor = geo.attributes.normal;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    if (nor) n.fromBufferAttribute(nor, i);
    const r = fn(_v, n, i);
    if (typeof r === 'number') col.setXYZ(i, col.getX(i) * r, col.getY(i) * r, col.getZ(i) * r);
    else col.setXYZ(i, col.getX(i) * r[0], col.getY(i) * r[1], col.getZ(i) * r[2]);
  }
  return geo;
}

/** Tints the whole geometry with a colour (multiplying existing vertex colours). */
export function tint(geo, color) {
  _c.set(color);
  const r = _c.r, g = _c.g, b = _c.b;
  return paint(geo, () => [r, g, b]);
}

/** Sets a float attribute on every vertex via fn(position, index). */
export function setAttr(geo, name, fn) {
  const pos = geo.attributes.position;
  const arr = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) { _v.fromBufferAttribute(pos, i); arr[i] = typeof fn === 'number' ? fn : fn(_v, i); }
  geo.setAttribute(name, new THREE.BufferAttribute(arr, 1));
  return geo;
}

/** Displaces vertices along fn(position, normal) -> offset distance along normal (or a Vector3). */
export function displace(geo, fn) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i); n.fromBufferAttribute(nor, i);
    const d = fn(_v, n, i);
    if (typeof d === 'number') _v.addScaledVector(n, d); else _v.add(d);
    pos.setXYZ(i, _v.x, _v.y, _v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Transform helper: returns the geometry after applying translate/rotate/scale. */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export function xform(geo, { p = [0, 0, 0], r = [0, 0, 0], s = 1 } = {}) {
  _e.set(r[0], r[1], r[2], 'YXZ'); _q.setFromEuler(_e);
  if (typeof s === 'number') _s.set(s, s, s); else _s.set(s[0], s[1], s[2]);
  _p.set(p[0], p[1], p[2]);
  _m.compose(_p, _q, _s);
  geo.applyMatrix4(_m);
  return geo;
}
export function mat4(p = [0, 0, 0], r = [0, 0, 0], s = 1) {
  const e = new THREE.Euler(r[0], r[1], r[2], 'YXZ');
  const sc = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(s[0], s[1], s[2]);
  return new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), new THREE.Quaternion().setFromEuler(e), sc);
}

/**
 * Merge geometries, normalising attribute sets so they are compatible.
 * Every geometry gets position/normal/uv/color (+ any extra float attributes found, default 0).
 */
export function merge(geos) {
  geos = geos.filter(Boolean);
  if (!geos.length) return new THREE.BufferGeometry();
  const extra = new Set();
  for (const g of geos) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) extra.add(k);
  let vCount = 0, iCount = 0;
  for (const g of geos) { vCount += g.attributes.position.count; iCount += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2), col = new Float32Array(vCount * 3);
  const ex = {};
  for (const k of extra) ex[k] = new Float32Array(vCount * geos.find((g) => g.attributes[k]).attributes[k].itemSize);
  const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  let vo = 0, io = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array.subarray(0, n * 3), vo * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array.subarray(0, n * 3), vo * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array.subarray(0, n * 2), vo * 2);
    if (g.attributes.color) col.set(g.attributes.color.array.subarray(0, n * 3), vo * 3); else col.fill(1, vo * 3, (vo + n) * 3);
    for (const k of extra) if (g.attributes[k]) ex[k].set(g.attributes[k].array.subarray(0, n * g.attributes[k].itemSize), vo * g.attributes[k].itemSize);
    if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[io + i] = a[i] + vo; io += a.length; }
    else { for (let i = 0; i < n; i++) idx[io + i] = vo + i; io += n; }
    vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const k of extra) out.setAttribute(k, new THREE.BufferAttribute(ex[k], geos.find((g) => g.attributes[k]).attributes[k].itemSize));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** Box-projects UVs in world units (so textures tile at a consistent density). */
export function uvBox(geo, scale = 1) {
  if (geo.index) geo = geo.toNonIndexed();
  const pos = geo.attributes.position;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ny >= nx && ny >= nz) { uv[i * 2] = x * scale; uv[i * 2 + 1] = z * scale; }
    else if (nx >= nz) { uv[i * 2] = z * scale; uv[i * 2 + 1] = y * scale; }
    else { uv[i * 2] = x * scale; uv[i * 2 + 1] = y * scale; }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

export function v3(x = 0, y = 0, z = 0) { return new THREE.Vector3(x, y, z); }
