// Sculpting toolkit: swept organic tubes, chiselled rocks, lathed profiles, ribbons and cards.
import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RNG, fbm3, noise3, TAU, ensureColor, uvBox, lerp, smooth, clamp } from '../core/util.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

/**
 * Sweeps a (possibly lobed, noisy, twisting) cross-section along a spline.
 * pts: Vector3[] control points. radius: number | (t)=>number.
 */
export function tube(pts, radius, o = {}) {
  const { radial = 10, twist = 0, uRep = 2, vScale = 0.3, lobes = null, noise = 0, noiseFreq = 0.5, seed = 0, capEnd = true, capStart = false, segLen = 0.5, squash = 1 } = o;
  const curve = pts.getPointAt ? pts : new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  const len = curve.getLength();
  const N = o.seg || Math.max(3, Math.ceil(len / segLen));
  const fr = curve.computeFrenetFrames(N, false);
  const R1 = radial + 1;
  const extra = (capEnd ? 1 : 0) + (capStart ? 1 : 0);
  const pos = new Float32Array(((N + 1) * R1 + extra) * 3), uv = new Float32Array(((N + 1) * R1 + extra) * 2);
  const idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    curve.getPointAt(t, _c);
    const r = typeof radius === 'function' ? radius(t) : radius;
    const n = fr.normals[i], b = fr.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j % radial) / radial * TAU, aa = a + twist * t;
      let m = lobes ? lobes(t, a) : 1;
      _a.copy(n).multiplyScalar(Math.cos(aa)).addScaledVector(b, Math.sin(aa) * squash);
      if (noise) m *= 1 + noise * fbm3((_c.x + _a.x * r) * noiseFreq + seed, (_c.y + _a.y * r) * noiseFreq, (_c.z + _a.z * r) * noiseFreq, 3);
      const k = (i * R1 + j) * 3;
      pos[k] = _c.x + _a.x * r * m; pos[k + 1] = _c.y + _a.y * r * m; pos[k + 2] = _c.z + _a.z * r * m;
      uv[(i * R1 + j) * 2] = j / radial * uRep; uv[(i * R1 + j) * 2 + 1] = t * len * vScale;
    }
    if (i < N) for (let j = 0; j < radial; j++) {
      const p0 = i * R1 + j, p1 = p0 + 1, p2 = p0 + R1, p3 = p2 + 1;
      idx.push(p0, p2, p1, p1, p2, p3);
    }
  }
  let vi = (N + 1) * R1;
  if (capEnd) {
    curve.getPointAt(1, _c); const tg = fr.tangents[N]; const r = typeof radius === 'function' ? radius(1) : radius;
    pos[vi * 3] = _c.x + tg.x * r * 0.6; pos[vi * 3 + 1] = _c.y + tg.y * r * 0.6; pos[vi * 3 + 2] = _c.z + tg.z * r * 0.6;
    uv[vi * 2] = 0.5; uv[vi * 2 + 1] = len * vScale;
    for (let j = 0; j < radial; j++) idx.push(N * R1 + j, vi, N * R1 + j + 1);
    vi++;
  }
  if (capStart) {
    curve.getPointAt(0, _c); const tg = fr.tangents[0]; const r = typeof radius === 'function' ? radius(0) : radius;
    pos[vi * 3] = _c.x - tg.x * r * 0.6; pos[vi * 3 + 1] = _c.y - tg.y * r * 0.6; pos[vi * 3 + 2] = _c.z - tg.z * r * 0.6;
    uv[vi * 2] = 0.5; uv[vi * 2 + 1] = 0;
    for (let j = 0; j < radial; j++) idx.push(j, j + 1, vi);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nor = g.attributes.normal;
  for (let i = 0; i <= N; i++) { // weld the seam
    const p = i * R1, q = p + radial;
    _a.fromBufferAttribute(nor, p).add(_b.fromBufferAttribute(nor, q)).normalize();
    nor.setXYZ(p, _a.x, _a.y, _a.z); nor.setXYZ(q, _a.x, _a.y, _a.z);
  }
  return ensureColor(g);
}

/** Chiselled stylised rock: noisy sphere cut by random planes, creased normals. */
export function rock(seed = 1, o = {}) {
  const { detail = 2, sx = 1, sy = 0.8, sz = 1, rough = 0.3, cuts = 7, freq = 1.0, crease = 0.55, flat = -0.55, strata = 0 } = o;
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const rng = new RNG(seed * 7 + 3);
  const planes = [];
  for (let k = 0; k < cuts; k++) {
    const n = new THREE.Vector3(rng.range(-1, 1), rng.range(-0.3, 1), rng.range(-1, 1)).normalize();
    planes.push([n, rng.range(0.55, 0.92)]);
  }
  const pos = g.attributes.position, s = seed * 3.71;
  for (let i = 0; i < pos.count; i++) {
    _a.fromBufferAttribute(pos, i).normalize();
    const r = 1 + rough * fbm3(_a.x * freq + s, _a.y * freq + s * 0.7, _a.z * freq - s, 3) * 1.6;
    _b.copy(_a).multiplyScalar(r);
    for (const [n, d] of planes) { const q = _b.dot(n) - d; if (q > 0) _b.addScaledVector(n, -q * 0.92); }
    const dn = 0.04 * noise3(_b.x * 3.3 + s, _b.y * 3.3, _b.z * 3.3);
    _b.addScaledVector(_a, dn);
    if (strata) { const st = Math.sin(_b.y * strata + s) * 0.06; _b.x *= 1 + st; _b.z *= 1 + st; }
    if (_b.y < flat) _b.y = flat + (_b.y - flat) * 0.25;
    pos.setXYZ(i, _b.x * sx, _b.y * sy, _b.z * sz);
  }
  g = toCreasedNormals(g, crease);
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  ensureColor(g);
  const col = g.attributes.color, p2 = g.attributes.position;
  for (let i = 0; i < p2.count; i++) { const y = p2.getY(i) / sy; const k = 0.62 + 0.38 * smooth(-0.7, 0.5, y); col.setXYZ(i, k, k, k); }
  return g;
}

/** Soft noise-displaced blob (bush cores, mounds, boulders worn smooth). */
export function blob(seed = 1, o = {}) {
  const { detail = 2, sx = 1, sy = 1, sz = 1, rough = 0.25, freq = 1.3, flat = -9 } = o;
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const pos = g.attributes.position, s = seed * 5.13;
  for (let i = 0; i < pos.count; i++) {
    _a.fromBufferAttribute(pos, i).normalize();
    const r = 1 + rough * fbm3(_a.x * freq + s, _a.y * freq - s, _a.z * freq + s * 0.3, 3) * 1.8;
    _a.multiplyScalar(r);
    if (_a.y < flat) _a.y = flat;
    pos.setXYZ(i, _a.x * sx, _a.y * sy, _a.z * sz);
  }
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  return ensureColor(g);
}

/** Lathe a profile [[r, y], ...] around Y. Optionally spline-smoothed. */
export function lathe(profile, segs = 16, o = {}) {
  const { smoothN = 0, uRep = 1, vRep = 1, phi = TAU, phiStart = 0 } = o;
  let pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y));
  if (smoothN) pts = new THREE.SplineCurve(pts).getPoints(smoothN).map((p) => (p.x = Math.max(p.x, 0.0001), p));
  const g = new THREE.LatheGeometry(pts, segs, phiStart, phi);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uRep, uv.getY(i) * vRep);
  return ensureColor(g);
}

/** Rounded box with world-unit box-projected UVs. */
export function box(w, h, d, r = 0.04, uvScale = 1 / 3, seg = 2) {
  const g = new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w * 0.49, h * 0.49, d * 0.49));
  return ensureColor(uvBox(g, uvScale));
}

/** A single wooden board, grain along Z, mapped onto one plank of the wood texture. */
export function plank(len, w, t, k = 0, r = 0.02) {
  let g = new RoundedBoxGeometry(w, t, len, 1, Math.min(r, t * 0.45));
  if (g.index) g = g.toNonIndexed();
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  const ki = ((Math.floor(k) % 4) + 4) % 4, off = (k * 0.371) % 1;
  for (let i = 0; i < pos.count; i++) {
    const side = Math.abs(nor.getX(i)) > 0.7;
    const a = side ? pos.getY(i) / t : pos.getX(i) / w;
    uv.setXY(i, (ki + 0.1 + 0.8 * clamp(a + 0.5, 0, 1)) / 4, pos.getZ(i) * 0.4 + off);
  }
  return ensureColor(g);
}

const TILES = { sprig: [0, 0], fern: [0.5, 0], vine: [0, 0.5], ivy: [0.5, 0.5] };

/** Accumulates alpha cards / ribbons (foliage) into one geometry. */
export class Cards {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.w = []; this.g = []; this.i = []; this.count = 0; this.glow = 0; }
  /** Quad centred at `c` spanned by right/up half-vectors. normal: shading normal. */
  quad(c, right, up, tile, normal, color, windLo = 0.3, windHi = 1) {
    const [u0, v0] = TILES[tile];
    const b = this.count;
    const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [sx, sy] = P[k];
      this.p.push(c.x + right.x * sx + up.x * sy, c.y + right.y * sx + up.y * sy, c.z + right.z * sx + up.z * sy);
      this.n.push(normal.x, normal.y, normal.z);
      this.uv.push(u0 + (sx * 0.5 + 0.5) * 0.5, v0 + (sy * 0.5 + 0.5) * 0.5);
      this.c.push(color.r, color.g, color.b);
      this.w.push(sy < 0 ? windLo : windHi); this.g.push(this.glow);
    }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
    this.count += 4;
  }
  /**
   * Ribbon along points; sideFn(k,t) gives the half-width vector; v runs along the ribbon.
   * colorFn(t) -> THREE.Color, windFn(t) -> number. tile may be null for untextured ribbons.
   */
  ribbon(points, sideFn, tile, normalFn, colorFn, windFn, vRange = [0, 1]) {
    const [u0, v0] = tile ? TILES[tile] : [0, 0];
    const us = tile ? 0.5 : 1;
    const b = this.count, n = points.length;
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1), pt = points[k], s = sideFn(k, t), nn = normalFn(k, t), col = colorFn(t), w = windFn(t);
      for (const sg of [-1, 1]) {
        this.p.push(pt.x + s.x * sg, pt.y + s.y * sg, pt.z + s.z * sg);
        this.n.push(nn.x, nn.y, nn.z);
        this.uv.push(u0 + (sg * 0.5 + 0.5) * us, v0 + lerp(vRange[0], vRange[1], t) * us);
        this.c.push(col.r, col.g, col.b);
        this.w.push(w); this.g.push(this.glow);
      }
      if (k < n - 1) { const q = b + k * 2; this.i.push(q, q + 1, q + 3, q, q + 3, q + 2); }
    }
    this.count += n * 2;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aWind', new THREE.Float32BufferAttribute(this.w, 1));
    if (this.g.some((x) => x > 0)) g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.g, 1));
    g.setIndex(this.i);
    return g;
  }
}

/** Random unit vector with y >= minY. */
export function randDir(rng, minY = -1, out = new THREE.Vector3()) {
  for (;;) {
    const y = rng.range(-1, 1), a = rng.range(0, TAU), r = Math.sqrt(1 - y * y);
    if (y >= minY) return out.set(Math.cos(a) * r, y, Math.sin(a) * r);
  }
}

/** Sagging polyline between two points (ropes, chains, vines). */
export function sag(a, b, drop, n = 10) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n; const p = new THREE.Vector3().lerpVectors(a, b, t); p.y -= Math.sin(t * Math.PI) * drop; pts.push(p); }
  return pts;
}
