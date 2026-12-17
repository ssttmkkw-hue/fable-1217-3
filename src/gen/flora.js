// Flora generators — every plant in the world is grown here from code.
import * as THREE from 'three';
import { RNG, TAU, lerp, smooth, paint, setAttr, merge, xform, noise3, clamp } from '../core/util.js';
import { tube, blob, lathe, Cards, randDir } from './geo.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (r, g, b) => new THREE.Color(r, g, b);
const UP = V(0, 1, 0);
const _t = new THREE.Color();

/** Leaf palettes (linear colour, multiplied with the near-white leaf atlas). */
export const PAL = {
  emerald: { top: C(0.30, 0.56, 0.07), bottom: C(0.02, 0.13, 0.06), core: C(0.02, 0.07, 0.03) },
  spring: { top: C(0.52, 0.66, 0.08), bottom: C(0.06, 0.20, 0.05), core: C(0.03, 0.09, 0.03) },
  teal: { top: C(0.14, 0.50, 0.20), bottom: C(0.015, 0.12, 0.08), core: C(0.01, 0.06, 0.04) },
  gold: { top: C(0.85, 0.58, 0.07), bottom: C(0.30, 0.16, 0.03), core: C(0.12, 0.07, 0.02) },
  blossom: { top: C(0.95, 0.38, 0.52), bottom: C(0.36, 0.07, 0.25), core: C(0.14, 0.04, 0.10) },
  violet: { top: C(0.55, 0.30, 0.85), bottom: C(0.14, 0.05, 0.30), core: C(0.06, 0.03, 0.12) },
  cave: { top: C(0.10, 0.55, 0.60), bottom: C(0.02, 0.10, 0.20), core: C(0.01, 0.05, 0.08) },
};

/** Adds a fluffy ball of leaf cards (shaded with spherical normals). */
export function puff(cards, rng, c, R, n, size, pal, o = {}) {
  const { sy = 0.8, minY = -0.35, tile = 'sprig', wind = 1 } = o;
  const d = V(), nd = V(), right = V(), up = V(), pos = V(), nor = V(), tmp = V();
  for (let i = 0; i < n; i++) {
    randDir(rng, minY, d);
    const rr = R * rng.range(0.72, 1.02);
    pos.set(c.x + d.x * rr, c.y + d.y * rr * sy, c.z + d.z * rr);
    nd.copy(d).add(tmp.set(rng.range(-0.7, 0.7), rng.range(-0.3, 0.7), rng.range(-0.7, 0.7))).normalize();
    right.crossVectors(Math.abs(nd.y) > 0.9 ? V(1, 0, 0) : UP, nd).normalize();
    up.crossVectors(nd, right);
    const roll = rng.range(0, TAU), s = size * rng.range(0.75, 1.25), cs = Math.cos(roll) * s, sn = Math.sin(roll) * s;
    const r2 = tmp.copy(right).multiplyScalar(cs).addScaledVector(up, sn).clone();
    const u2 = up.multiplyScalar(cs).addScaledVector(right, -sn);
    nor.copy(d).multiplyScalar(0.8).add(V(0, 0.4, 0)).normalize();
    const k = clamp(d.y * 0.55 + 0.5 + rng.range(-0.18, 0.18), 0, 1);
    _t.copy(pal.bottom).lerp(pal.top, k * k * 0.9 + 0.1 * k);
    const j = rng.range(0.82, 1.18); _t.r *= j * rng.range(0.9, 1.15); _t.g *= j; _t.b *= j * rng.range(0.85, 1.2);
    const w = wind * rng.range(0.35, 1);
    cards.quad(pos, r2, u2, tile, nor, _t, w * 0.6, w);
  }
}

/** Solid dark inner volume for a canopy puff so the sky doesn't shine through. */
export function puffCore(seed, c, R, pal, sy = 0.8) {
  const g = blob(seed, { detail: 1, rough: 0.3, sx: R * 0.74, sy: R * 0.74 * sy, sz: R * 0.74 });
  g.translate(c.x, c.y, c.z);
  paint(g, (p, n) => { const k = 0.6 + 0.9 * smooth(-0.4, 1, n.y); return [pal.core.r * k * 2.2, pal.core.g * k * 2.2, pal.core.b * k * 2.2]; });
  setAttr(g, 'aWind', 0.2);
  return g;
}

/** A trailing vine / moss strand hanging from `anchor`. */
export function hangVine(cards, rng, anchor, len, pal, o = {}) {
  const { width = 0.28, tile = 'vine', segs = 6 } = o;
  const a = rng.range(0, TAU), side = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(width), nor = V(-Math.sin(a), 0.3, Math.cos(a)).normalize();
  const pts = [];
  const sway = V(rng.range(-0.25, 0.25), 0, rng.range(-0.25, 0.25));
  for (let i = 0; i <= segs; i++) { const t = i / segs; pts.push(V(anchor.x + sway.x * t * t, anchor.y - len * t, anchor.z + sway.z * t * t)); }
  const top = pal.top.clone().lerp(pal.bottom, 0.3), bot = pal.top.clone().multiplyScalar(1.15);
  const reps = Math.max(1, Math.round(len / (width * 4)));
  cards.ribbon(pts, () => side, tile, () => nor, (t) => _t.copy(top).lerp(bot, t), (t) => t * t * 1.3 + 0.05, [reps > 1 ? 1 : 1, 0]);
}

/**
 * A giant storybook tree. Returns { bark, leaves, core, top } geometries in local space (y=0 ground).
 * o.ground(lx, lz) -> terrain height offset around the tree, used to seat the roots.
 */
export function giantTree(seed, o = {}) {
  const rng = new RNG(seed);
  const { h = 22, r = 1.4, lean = 0.07, branches = 5, puffR = 4.0, pal = PAL.emerald, roots = 6, detail = 1, vines = 4, cardsPerPuff = 64, cardSize = 0.95, ground = () => 0, lowBranch = false, crown = true } = o;
  const bark = [], cores = [], cards = new Cards();
  const lx = rng.range(-1, 1) * lean * h, lz = rng.range(-1, 1) * lean * h;
  const spine = [V(0, -1.5, 0), V(lx * 0.04, h * 0.1, lz * 0.04), V(lx * 0.3 + rng.range(-0.7, 0.7), h * 0.38, lz * 0.3 + rng.range(-0.7, 0.7)), V(lx * 0.7 + rng.range(-0.8, 0.8), h * 0.7, lz * 0.7 + rng.range(-0.8, 0.8)), V(lx, h, lz)];
  const curve = new THREE.CatmullRomCurve3(spine, false, 'centripetal');
  const ph = rng.range(0, TAU), nl = rng.int(4, 6);
  const rad = (t) => r * (0.46 + 0.54 * Math.pow(1 - t, 1.25)) * (1 + 0.95 * Math.exp(-t * 13));
  const trunk = tube(curve, rad, {
    radial: Math.round(28 * detail), segLen: 0.8 / detail, twist: rng.range(-1.6, 1.6), uRep: Math.max(2, Math.round(r * 2.6)), vScale: 0.15,
    lobes: (t, a) => 1 + (0.17 * Math.exp(-t * 8) + 0.04) * Math.cos(nl * a + ph) + 0.05 * Math.cos(2 * a + ph * 2.1),
    noise: 0.11, noiseFreq: 0.33, seed,
  });
  paint(trunk, (p) => { const k = 0.62 + 0.38 * smooth(0, 4, p.y); const n = 0.9 + 0.2 * noise3(p.x * 0.4 + seed, p.y * 0.15, p.z * 0.4); return [k * n * 1.04, k * n, k * n * 0.96]; });
  bark.push(trunk);
  // roots
  for (let i = 0; i < roots; i++) {
    const a = i / roots * TAU + rng.range(-0.35, 0.35), L = rng.range(2.6, 6.2) * (r / 1.4), dx = Math.cos(a), dz = Math.sin(a);
    const h0 = rng.range(0.6, 1.7) * r, wig = rng.range(-0.8, 0.8), wig2 = rng.range(-1.2, 1.2);
    const at = (dist, y, w) => { const x = dx * dist - dz * w, z = dz * dist + dx * w; return V(x, y + ground(x, z), z); };
    const pts = [at(r * 0.5, h0, 0), at(r * 1.25, h0 * 0.72, 0), at(r + L * 0.42, h0 * 0.22 + 0.15, wig), at(r + L * 0.78, 0.02, wig2), at(r + L, -0.7, wig2 * 1.3)];
    const rr = r * rng.range(0.3, 0.46);
    const g = tube(pts, (t) => rr * Math.pow(1 - t, 0.75) + 0.07, { radial: Math.round(9 * detail), segLen: 0.5, uRep: 2, vScale: 0.3, noise: 0.16, noiseFreq: 0.7, seed: seed + i * 3 });
    paint(g, (p) => 0.62 + 0.3 * smooth(0, 1.2, p.y - ground(p.x, p.z)));
    bark.push(g);
  }
  // limbs + foliage
  const limb = (t0, a, elev, L, r0, withPuff = true, droop = 0) => {
    const base = curve.getPointAt(t0);
    const dir = V(Math.cos(a) * Math.cos(elev), Math.sin(elev), Math.sin(a) * Math.cos(elev));
    const side = V(-Math.sin(a), 0, Math.cos(a));
    const p1 = base.clone().addScaledVector(dir, L * 0.4).add(V(0, L * 0.06, 0)).addScaledVector(side, rng.range(-0.8, 0.8));
    const p2 = base.clone().addScaledVector(dir, L * 0.78).addScaledVector(side, rng.range(-1.2, 1.2)).add(V(0, -droop * 0.5, 0));
    const p3 = base.clone().addScaledVector(dir, L).add(V(0, L * 0.12 - droop, 0));
    const g = tube([base, p1, p2, p3], (t) => r0 * Math.pow(1 - t, 0.8) + 0.07, { radial: Math.round(8 * detail), segLen: 0.7, uRep: 2, vScale: 0.25, noise: 0.12, seed: seed + a });
    paint(g, () => 0.8);
    bark.push(g);
    if (withPuff) {
      const R = puffR * rng.range(0.8, 1.2);
      puff(cards, rng, p3, R, cardsPerPuff, cardSize, pal);
      cores.push(puffCore(seed + a * 7, p3, R, pal));
      const mid = p2.clone().lerp(p1, 0.4).add(V(0, R * 0.25, 0));
      puff(cards, rng, mid, R * 0.7, Math.round(cardsPerPuff * 0.6), cardSize, pal);
      cores.push(puffCore(seed + a * 11, mid, R * 0.7, pal));
      for (let v = 0; v < vines; v++) if (rng.chance(0.5)) {
        const an = p3.clone().add(V(rng.range(-R, R) * 0.6, -R * 0.45, rng.range(-R, R) * 0.6));
        hangVine(cards, rng, an, rng.range(1.5, 4.5), pal);
      }
    }
    return [p1, p2, p3];
  };
  const a0 = rng.range(0, TAU);
  for (let i = 0; i < branches; i++) {
    const t0 = lerp(0.5, 0.9, (i + rng.range(0, 0.8)) / branches);
    limb(t0, a0 + i * 2.4 + rng.range(-0.4, 0.4), rng.range(0.12, 0.65), rng.range(5.5, 9) * (h / 22), r * 0.3 * (1.25 - t0 * 0.6));
  }
  if (lowBranch) {
    const a = typeof lowBranch === 'number' ? lowBranch : rng.range(0, TAU);
    const pts = limb(rng.range(0.24, 0.32), a, 0.12, r * 4.2, r * 0.26, false, 1.2);
    const R = 1.7;
    puff(cards, rng, pts[2], R, 46, 0.5, pal);
    cores.push(puffCore(seed + 99, pts[2], R, pal));
    puff(cards, rng, pts[1], R * 0.7, 26, 0.45, pal);
    for (let v = 0; v < 5; v++) hangVine(cards, rng, pts[1].clone().lerp(pts[2], rng.next()).add(V(rng.range(-0.6, 0.6), -0.5, rng.range(-0.6, 0.6))), rng.range(1.2, 3.2), pal);
  }
  const top = curve.getPointAt(1);
  if (crown) {
    const R = puffR * 1.25;
    puff(cards, rng, top.clone().add(V(0, R * 0.3, 0)), R, Math.round(cardsPerPuff * 1.3), cardSize, pal);
    cores.push(puffCore(seed + 5, top.clone().add(V(0, R * 0.3, 0)), R, pal));
  }
  const trunkAt = (y) => { let lo = 0, hi = 1; for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (curve.getPointAt(mid).y < y) lo = mid; else hi = mid; } const p = curve.getPointAt(lo); return { x: p.x, z: p.z, r: rad(lo) }; };
  return { bark: merge(bark), leaves: cards.build(), core: merge(cores), top, r, trunkAt };
}

/** Slender understory tree whose canopy sits inside the camera frame. */
export function smallTree(seed, o = {}) {
  const rng = new RNG(seed), cards = new Cards(), bark = [], cores = [];
  const { h = rng.range(5, 9), r = rng.range(0.16, 0.3), pal = PAL.emerald, puffR = rng.range(1.3, 2.1), cardSize = 0.5, n = 40 } = o;
  const lx = rng.range(-1.6, 1.6), lz = rng.range(-1.2, 1.2);
  const spine = [V(0, -0.4, 0), V(lx * 0.25, h * 0.35, lz * 0.3), V(lx * 0.9, h * 0.7, lz * 0.8), V(lx * 0.6, h, lz * 0.5)];
  const curve = new THREE.CatmullRomCurve3(spine, false, 'centripetal');
  const g = tube(curve, (t) => r * (1 - 0.65 * t) * (1 + 0.6 * Math.exp(-t * 12)), { radial: 8, segLen: 0.6, uRep: 1, vScale: 0.3, noise: 0.1, seed });
  paint(g, () => 0.8); bark.push(g);
  const k = rng.int(3, 5);
  for (let i = 0; i < k; i++) {
    const t0 = lerp(0.55, 0.95, i / (k - 1)), base = curve.getPointAt(t0), a = i * 2.3 + rng.range(0, 1), L = puffR * rng.range(0.7, 1.4);
    const end = base.clone().add(V(Math.cos(a) * L, L * rng.range(0.1, 0.5), Math.sin(a) * L));
    const b = tube([base, base.clone().lerp(end, 0.5).add(V(0, 0.25, 0)), end], (t) => r * 0.45 * (1 - t) + 0.025, { radial: 5, seg: 4, uRep: 1 });
    paint(b, () => 0.75); bark.push(b);
    const R = puffR * rng.range(0.7, 1.1);
    puff(cards, rng, end, R, n, cardSize, pal, { wind: 0.8 });
    cores.push(puffCore(seed + i, end, R, pal));
  }
  const top = curve.getPointAt(1), R = puffR * 1.1;
  puff(cards, rng, top, R, Math.round(n * 1.2), cardSize, pal, { wind: 0.8 });
  cores.push(puffCore(seed + 77, top, R, pal));
  if (rng.chance(0.6)) for (let v = 0; v < 3; v++) hangVine(cards, rng, top.clone().add(V(rng.range(-R, R) * 0.6, -R * 0.5, rng.range(-R, R) * 0.6)), rng.range(0.8, 2), pal, { width: 0.2 });
  return { bark: merge(bark), leaves: cards.build(), core: merge(cores) };
}

/** Bush: small leaf puff with core. */
export function bush(seed, R = 1, pal = PAL.emerald, o = {}) {
  const rng = new RNG(seed), cards = new Cards();
  const { n = 44, size = 0.34, lobes = 3 } = o;
  const cores = [];
  for (let i = 0; i < lobes; i++) {
    const c = V(rng.range(-0.5, 0.5) * R, R * rng.range(0.45, 0.75), rng.range(-0.5, 0.5) * R), r = R * rng.range(0.6, 0.85);
    puff(cards, rng, c, r, Math.round(n / lobes), size * R, pal, { sy: 0.85, minY: -0.2, wind: 0.6 });
    cores.push(puffCore(seed + i, c, r, pal, 0.85));
  }
  return { leaves: cards.build(), core: merge(cores) };
}

/** Fern rosette built from arching fern-frond ribbons. */
export function fern(seed, size = 1, pal = PAL.emerald) {
  const rng = new RNG(seed), cards = new Cards();
  const n = rng.int(7, 11);
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rng.range(-0.3, 0.3), L = size * rng.range(0.85, 1.4), rise = rng.range(0.45, 0.8) * L, w = L * 0.2;
    const dx = Math.cos(a), dz = Math.sin(a), side = V(-dz, 0, dx).multiplyScalar(w);
    const pts = [];
    for (let k = 0; k <= 5; k++) { const t = k / 5; pts.push(V(dx * L * t * 0.95, Math.sin(t * 2.2) * rise * 0.9 + 0.02, dz * L * t * 0.95)); }
    const j = rng.range(0.8, 1.2);
    const c0 = pal.bottom.clone().lerp(pal.top, 0.35).multiplyScalar(j), c1 = pal.top.clone().multiplyScalar(j * 1.15);
    cards.ribbon(pts, () => side, 'fern', (k, t) => V(dx * (0.3 - t * 0.6), 1, dz * (0.3 - t * 0.6)).normalize(), (t) => _t.copy(c0).lerp(c1, t), (t) => t * t * 0.9);
  }
  return cards.build();
}

/** Broad-leaf ground plant (uses the ivy tile). */
export function broadleaf(seed, size = 0.6, pal = PAL.spring) {
  const rng = new RNG(seed), cards = new Cards();
  const n = rng.int(5, 8);
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rng.range(-0.4, 0.4), tilt = rng.range(0.5, 1.1), s = size * rng.range(0.7, 1.2);
    const dir = V(Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt));
    const right = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(s * 0.5);
    const c = dir.clone().multiplyScalar(s * 0.5); c.y += 0.02;
    const nor = V().crossVectors(right, dir).normalize(); if (nor.y < 0) nor.negate();
    _t.copy(pal.bottom).lerp(pal.top, rng.range(0.5, 1));
    cards.quad(c, right, dir.multiplyScalar(s * 0.5), 'ivy', nor.lerp(UP, 0.5).normalize(), _t, 0.05, 0.7);
  }
  return cards.build();
}

/** Grass tuft: tapered blades (untextured ribbons, vertex-coloured). */
export function grassTuft(seed, o = {}) {
  const rng = new RNG(seed), cards = new Cards();
  const { blades = 5, h = 0.42, w = 0.035, base = C(0.03, 0.12, 0.02), tip = C(0.32, 0.55, 0.08), spread = 0.13 } = o;
  for (let i = 0; i < blades; i++) {
    const a = rng.range(0, TAU), ld = rng.range(0.15, 0.6), hh = h * rng.range(0.55, 1.25);
    const lx = Math.cos(a), lz = Math.sin(a), bx = rng.range(-1, 1) * spread, bz = rng.range(-1, 1) * spread;
    const pts = [V(bx, 0, bz), V(bx + lx * ld * hh * 0.25, hh * 0.5, bz + lz * ld * hh * 0.25), V(bx + lx * ld * hh * 0.8, hh, bz + lz * ld * hh * 0.8)];
    const sv = V(-lz, 0, lx), nor = V(lx * 0.3, 1, lz * 0.3).normalize();
    const j = rng.range(0.8, 1.25);
    cards.ribbon(pts, (k, t) => sv.clone().multiplyScalar(w * (1 - t * 0.92)), null, () => nor, (t) => _t.copy(base).lerp(tip, t).multiplyScalar(j), (t) => t * t);
  }
  return cards.build();
}

/** Flowers. type: daisy | cup | bell | spike | moon (glowing). */
export function flower(type, seed, o = {}) {
  const rng = new RNG(seed), cards = new Cards();
  const green0 = C(0.03, 0.13, 0.03), green1 = C(0.16, 0.36, 0.07);
  const stemH = (o.h || { daisy: 0.38, cup: 0.42, bell: 0.5, spike: 0.95, moon: 0.55 }[type]) * rng.range(0.8, 1.2);
  const lean = V(rng.range(-0.12, 0.12), 0, rng.range(-0.12, 0.12));
  const stemPts = [V(0, 0, 0), V(lean.x * 0.5, stemH * 0.5, lean.z * 0.5), V(lean.x, stemH, lean.z)];
  if (type === 'bell') { stemPts.push(V(lean.x + 0.1, stemH * 1.08, lean.z)); stemPts.push(V(lean.x + 0.2, stemH * 1.0, lean.z)); }
  const stemSide = V(0.012, 0, 0.006);
  cards.ribbon(stemPts, () => stemSide, null, () => UP, (t) => _t.copy(green0).lerp(green1, t), (t) => t * t * 0.8);
  cards.ribbon(stemPts, () => V(-0.006, 0, 0.012), null, () => UP, (t) => _t.copy(green0).lerp(green1, t), (t) => t * t * 0.8);
  // base leaves
  for (let i = 0; i < 3; i++) {
    const a = rng.range(0, TAU), L = stemH * rng.range(0.35, 0.6), dx = Math.cos(a), dz = Math.sin(a);
    const pts = [V(0, 0.01, 0), V(dx * L * 0.5, L * 0.45, dz * L * 0.5), V(dx * L, L * 0.5, dz * L)];
    cards.ribbon(pts, (k, t) => V(-dz, 0, dx).multiplyScalar(0.035 * Math.sin(t * 2.6 + 0.3)), null, () => UP, (t) => _t.copy(green0).lerp(green1, 0.4 + t * 0.6), (t) => t * 0.5);
  }
  const top = stemPts[stemPts.length - 1];
  const petal = (c, dir, upv, len, wid, c0, c1, cup, wind) => {
    const side = V().crossVectors(dir, upv).normalize();
    const pts = [];
    for (let k = 0; k <= 3; k++) { const t = k / 3; pts.push(c.clone().addScaledVector(dir, len * t).addScaledVector(upv, len * cup * Math.sin(t * 1.6))); }
    const nor = upv.clone().lerp(dir, 0.3).normalize();
    cards.ribbon(pts, (k, t) => side.clone().multiplyScalar(wid * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.9 + 0.2)), null, () => nor, (t) => _t.copy(c0).lerp(c1, t), () => wind);
  };
  const col = o.color || null;
  if (type === 'daisy') {
    const c0 = col ? col.clone().multiplyScalar(0.7) : C(0.9, 0.85, 0.7), c1 = col || C(1, 1, 0.95), n = 9;
    for (let i = 0; i < n; i++) { const a = i / n * TAU; petal(top, V(Math.cos(a), 0.15, Math.sin(a)).normalize(), UP, 0.085, 0.022, c0, c1, 0.15, 0.85); }
    const yc = C(1.0, 0.62, 0.05);
    cards.quad(top.clone().add(V(0, 0.012, 0)), V(0.022, 0, 0), V(0, 0, 0.022), 'sprig', UP, yc, 0.85, 0.85); // centre uses a leaf texel: fine at this size
  } else if (type === 'cup') {
    const c0 = col ? col.clone().multiplyScalar(0.45) : C(0.5, 0.05, 0.02), c1 = col || C(1.0, 0.25, 0.06);
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; petal(top, V(Math.cos(a) * 0.45, 0.9, Math.sin(a) * 0.45).normalize(), V(Math.cos(a), 0, Math.sin(a)), 0.1, 0.04, c0, c1, 0.25, 0.9); }
  } else if (type === 'bell') {
    const c0 = col ? col.clone().multiplyScalar(0.5) : C(0.12, 0.10, 0.55), c1 = col || C(0.35, 0.42, 1.0);
    for (let b = 0; b < 3; b++) {
      const bp = stemPts[2 + Math.min(b, 2)].clone().add(V(rng.range(-0.03, 0.03), -0.01 - b * 0.012, rng.range(-0.03, 0.03)));
      for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; petal(bp, V(Math.cos(a) * 0.3, -0.95, Math.sin(a) * 0.3).normalize(), V(Math.cos(a), 0, Math.sin(a)), 0.07, 0.026, c0, c1, 0.3, 0.95); }
    }
  } else if (type === 'spike') {
    const c0 = col ? col.clone().multiplyScalar(0.55) : C(0.45, 0.05, 0.35), c1 = col || C(1.0, 0.35, 0.75);
    const n = 13;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), a = i * 2.4, y = stemH * (0.42 + 0.58 * t), s = 0.06 * (1.15 - t * 0.7);
      const bp = V(lean.x * (y / stemH), y, lean.z * (y / stemH));
      petal(bp, V(Math.cos(a), -0.25, Math.sin(a)).normalize(), UP, s, s * 0.5, c0, _t.copy(c1).lerp(C(1, 0.8, 0.9), t * 0.5).clone(), 0.2, 0.5 + t * 0.5);
      petal(bp, V(Math.cos(a + 2.1), -0.25, Math.sin(a + 2.1)).normalize(), UP, s, s * 0.5, c0, c1, 0.2, 0.5 + t * 0.5);
    }
  } else if (type === 'moon') {
    const c0 = col ? col.clone().multiplyScalar(0.6) : C(0.1, 0.5, 0.7), c1 = col || C(0.55, 0.95, 1.0);
    cards.glow = 1;
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; petal(top, V(Math.cos(a), 0.35, Math.sin(a)).normalize(), UP, 0.14, 0.032, c1, c0, 0.25, 0.9); }
    for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * TAU; petal(top, V(Math.cos(a) * 0.5, 0.85, Math.sin(a) * 0.5).normalize(), V(Math.cos(a), 0, Math.sin(a)), 0.08, 0.02, c1, c1, 0.2, 0.9); }
    cards.glow = 0;
  }
  return cards.build();
}

/** Mushroom. o: { capR, h, cap, stem, glow (0..1), spots } */
export function mushroom(seed, o = {}) {
  const rng = new RNG(seed);
  const { capR = 0.14, h = 0.2, cap = C(0.75, 0.1, 0.06), stem = C(0.82, 0.76, 0.62), glow = 0, spots = true, under = null } = o;
  const sr = capR * rng.range(0.22, 0.3), ch = capR * rng.range(0.55, 0.9);
  const stemG = lathe([[sr * 1.35, 0], [sr * 1.15, h * 0.2], [sr * 0.9, h * 0.6], [sr, h + 0.01]], 8);
  paint(stemG, (p) => { const k = 0.7 + 0.3 * (p.y / h); return [stem.r * k, stem.g * k, stem.b * k]; });
  setAttr(stemG, 'aGlow', glow * 0.12);
  const prof = [[sr * 0.9, h + 0.005], [capR * 0.55, h - 0.005], [capR * 0.93, h - 0.03 * capR / 0.14], [capR, h + ch * 0.06], [capR * 0.9, h + ch * 0.45], [capR * 0.6, h + ch * 0.82], [capR * 0.25, h + ch * 0.97], [0, h + ch]];
  const capG = lathe(prof, 12);
  const un = under || C(0.9, 0.85, 0.7);
  const np = prof.length;
  const colA = capG.attributes.color, gl = new Float32Array(colA.count);
  for (let i = 0; i < colA.count; i++) {
    const k = i % np; const underSide = k <= 2;
    const cc = underSide ? un : cap; const sh = underSide ? 0.9 : 0.72 + 0.28 * (k / (np - 1));
    colA.setXYZ(i, cc.r * sh, cc.g * sh, cc.b * sh);
    gl[i] = glow * (underSide ? 1 : 0.22);
  }
  capG.setAttribute('aGlow', new THREE.BufferAttribute(gl, 1));
  const parts = [stemG, capG];
  if (spots) {
    const n = rng.int(4, 7);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU), rr = capR * rng.range(0.2, 0.8), t = rr / capR;
      const y = h + ch * Math.sqrt(Math.max(0, 1 - t * t)) * 0.95 + 0.004;
      const s = new THREE.IcosahedronGeometry(capR * rng.range(0.07, 0.13), 0);
      s.scale(1, 0.4, 1); s.translate(Math.cos(a) * rr, y, Math.sin(a) * rr);
      const sg = s.index ? s.toNonIndexed() : s; sg.computeVertexNormals();
      paint(sg, () => glow ? [un.r * 1.3, un.g * 1.3, un.b * 1.3] : [0.95, 0.92, 0.85]);
      setAttr(sg, 'aGlow', glow);
      parts.push(sg);
    }
  }
  const g = merge(parts);
  if (!glow) g.deleteAttribute('aGlow');
  return xform(g, { r: [rng.range(-0.25, 0.25), rng.range(0, TAU), rng.range(-0.25, 0.25)] });
}

/** Ivy sheet climbing a wall in the XY plane (facing +Z), w x h metres. */
export function ivy(seed, w, h, o = {}) {
  const rng = new RNG(seed), cards = new Cards();
  const { density = 1, pal = PAL.emerald, leaf = 0.26, hang = false } = o;
  const stems = Math.max(2, Math.round(w * 0.8 * density));
  const brown = C(0.12, 0.08, 0.04);
  for (let s = 0; s < stems; s++) {
    let x = rng.range(-w / 2, w / 2), y = hang ? h : 0;
    const top = h * rng.range(0.45, 1), pts = [];
    const steps = Math.ceil(top / 0.35);
    for (let i = 0; i <= steps; i++) {
      pts.push(V(x, y, 0.03));
      x = clamp(x + rng.range(-0.28, 0.28), -w / 2, w / 2); y += hang ? -0.35 : 0.35;
      if (i > 0 && rng.chance(0.9 * density)) {
        const n = rng.int(1, 3);
        for (let k = 0; k < n; k++) {
          const c = V(x + rng.range(-0.3, 0.3), y + rng.range(-0.2, 0.2), rng.range(0.05, 0.2));
          const a = rng.range(0, TAU), sz = leaf * rng.range(0.7, 1.4), cs = Math.cos(a) * sz, sn = Math.sin(a) * sz;
          const tz = rng.range(-0.5, 0.5);
          _t.copy(pal.bottom).lerp(pal.top, rng.range(0.25, 1)).multiplyScalar(rng.range(0.8, 1.2));
          cards.quad(c, V(cs, sn, tz * sz), V(-sn, cs, rng.range(-0.3, 0.3) * sz), 'ivy', V(rng.range(-0.3, 0.3), 0.45, 1).normalize(), _t, 0.12, 0.3);
        }
      }
    }
    if (pts.length > 1) cards.ribbon(pts, () => V(0.018, 0, 0), null, () => V(0, 0, 1), () => brown, () => 0);
  }
  return cards.build();
}

/** Fallen log / stump helper: a horizontal or vertical trunk section with broken end. */
export function logGeo(seed, len, r, o = {}) {
  const rng = new RNG(seed);
  const pts = o.pts || [V(0, 0, 0), V(len * 0.5, rng.range(-0.1, 0.1) * r, rng.range(-0.3, 0.3)), V(len, 0, 0)];
  const g = tube(pts, (t) => r * (1 - 0.18 * t) * (1 + 0.5 * Math.exp(-t * 16)), { radial: 14, segLen: 0.6, uRep: Math.max(2, Math.round(r * 3)), vScale: 0.2, noise: 0.12, noiseFreq: 0.5, seed, capEnd: true, capStart: true, lobes: (t, a) => 1 + 0.06 * Math.cos(5 * a + seed) });
  return g;
}
