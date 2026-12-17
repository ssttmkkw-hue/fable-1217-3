// Environment C — The Luminous Crystal Caverns: a tunnel from the stair tower, the
// great cavern with its glowing river and giant crystals, the resonance chasm with
// its singing crystals and floating stones, and the sanctuary of the Heartstone.
import * as THREE from 'three';
import { RNG, lerp, clamp, TAU, mat4, merge, xform, paint, tint, setAttr, ensureColor, smooth, fbm2, fbm3, ridged3, noise2, displace } from '../core/util.js';
import { M, G, enhance } from '../gfx/materials.js';
import { rock, tube, box, lathe, Cards } from '../gen/geo.js';
import { mushroom, flower, fern, hangVine, PAL } from '../gen/flora.js';
import * as A from '../gen/arch.js';
import { SURF } from '../systems/physics.js';
import { Shafts } from '../gfx/shafts.js';
import { makeField } from '../gfx/particles.js';
import { makeWater, makeWaterfall } from '../gfx/water.js';
import { wisp, crystalSwitch, platform, runeGlyph, tintGlow } from '../systems/interact.js';
import { makeGlowTex } from '../player/character.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (r, g, b) => new THREE.Color(r, g, b);
const ni = (g) => (g.index ? g.toNonIndexed() : g);
const win = (x, a, b, s) => smooth(a - s, a + s, x) * (1 - smooth(b - s, b + s, x));
export const CAVE = { x0: 236, x1: 356, river: -16.7, chasm: [297, 315], heart: V(337, -11.2, -3) };
const RIVER = [[262, -34], [266, -20], [271, -8], [269, 4], [273, 16]];

function riverDist(x, z) {
  let best = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) { const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1], dx = bx - ax, dz = bz - az; const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t)); }
  return best;
}
const baseY = (x) => lerp(lerp(-14, -16, smooth(238, 252, x)), -13.4, smooth(316, 330, x));
export function caveFloor(x, z) {
  let h = baseY(x) + fbm2(x * 0.09 + 11, z * 0.09 + 4, 3) * 1.5 * smooth(1.5, 7, Math.abs(z + 1.5)) + noise2(x * 0.4, z * 0.4) * 0.07;
  h += Math.pow(smooth(-11, -30, z), 1.4) * 26 * (0.75 + 0.25 * noise2(x * 0.05, 3));        // back wall sweep
  h -= smooth(9, 16, z) * 3.5;                                                                  // falls away toward the lens
  const tunnel = 1 - smooth(244, 254, x);                                                       // tunnel walls
  h += tunnel * (Math.pow(smooth(-9.5, -13.5, z), 1.2) * 14);
  h = lerp(h, CAVE.river - 1.5 + noise2(x * 0.5, z * 0.5) * 0.25, 1 - smooth(2.6, 6.5, riverDist(x, z) + noise2(x * 0.3, z * 0.3) * 1.2));
  h = lerp(h, -40, win(x, CAVE.chasm[0], CAVE.chasm[1], 0.3) * (1 - smooth(-22, -30, z)));       // the chasm
  const hd = Math.hypot(x - CAVE.heart.x, z - CAVE.heart.z);
  h = lerp(h, -13.4, 1 - smooth(8, 13, hd));                                                    // sanctuary terrace
  return h;
}
export function caveCeil(x, z) {
  const open = smooth(244, 260, x) * (1 - 0.35 * smooth(318, 345, x));
  const hgt = lerp(6.5, 29, open) + fbm2(x * 0.07, z * 0.07 + 9, 3) * 5 * open;
  let y = baseY(x) + hgt * (1 - 0.92 * Math.pow(smooth(-6, -31, z), 1.6)) - Math.abs(noise2(x * 0.33, z * 0.33)) * 2.2;
  return y;
}

/** Cluster of hexagonal crystal spires. */
export function crystalCluster(seed, o = {}) {
  const rng = new RNG(seed), { n = 6, h = 3, r = 0.5, color = C(0.25, 0.6, 1.0), spread = 0.5, tilt = 0.5 } = o, parts = [];
  for (let i = 0; i < n; i++) {
    const main = i === 0, hh = h * (main ? 1 : rng.range(0.3, 0.75)), rr = r * (main ? 1 : rng.range(0.35, 0.7)), tipH = rr * rng.range(1.5, 2.6);
    const body = new THREE.CylinderGeometry(rr * 0.8, rr, hh, 6, 1); body.translate(0, hh / 2, 0);
    const tip = new THREE.ConeGeometry(rr * 0.8, tipH, 6); tip.translate(0, hh + tipH / 2, 0);
    const g = merge([ni(body), ni(tip)]);
    const top = hh + tipH, cc = color.clone().offsetHSL(rng.range(-0.045, 0.045), 0, 0), facet = [0, 1, 2, 3, 4, 5].map(() => rng.range(0.5, 1.35));
    // gem shading: every facet catches the inner light differently; the glow pools at the root and the tip
    const pos = g.attributes.position, col = ensureColor(g).attributes.color, gl = new Float32Array(pos.count);
    for (let t = 0; t < pos.count; t += 3) {
      const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3, cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
      const f = facet[((Math.round(Math.atan2(cz, cx) / (TAU / 6)) % 6) + 6) % 6];
      for (let k = t; k < t + 3; k++) { const ty = clamp(pos.getY(k) / top, 0, 1), q = (0.26 + 0.5 * ty) * f; col.setXYZ(k, cc.r * q, cc.g * q, cc.b * q); gl[k] = (0.22 + 0.95 * Math.pow(1 - ty, 2) + 0.4 * Math.pow(ty, 6)) * (0.55 + 0.45 * f); }
    }
    g.setAttribute('aGlow', new THREE.BufferAttribute(gl, 1));
    const a = rng.range(0, TAU), d = main ? 0 : rr + r * spread * rng.range(0.5, 1.6);
    xform(g, { r: [main ? rng.range(-0.1, 0.1) : Math.cos(a) * tilt * rng.range(0.4, 1.2), rng.range(0, TAU), main ? rng.range(-0.1, 0.1) : -Math.sin(a) * tilt * rng.range(0.4, 1.2)] });
    xform(g, { p: [Math.sin(a) * d, -0.25, Math.cos(a) * d] });
    parts.push(g);
  }
  return merge(parts);
}

function surfaceGrid(x0, x1, z0, z1, step, fn, flipped) {
  const nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step), pos = new Float32Array((nx + 1) * (nz + 1) * 3), idx = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const k = j * (nx + 1) + i, x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz; pos[k * 3] = x; pos[k * 3 + 1] = fn(x, z); pos[k * 3 + 2] = z; }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; if (flipped) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((nx + 1) * (nz + 1) * 2), 2));
  return ensureColor(g);
}

export function buildCaverns(S, ctx) {
  const rng = new RNG(31337), dens = ctx.density, F = caveFloor;
  const BLUE = C(0.1, 0.42, 1.0), VIOLET = C(0.5, 0.2, 1.0), TEAL = C(0.06, 0.78, 0.7), GOLD = C(1.0, 0.55, 0.12);

  // ---------------- shell: floor, ceiling ----------------
  const fg = surfaceGrid(232, 360, -34, 18, 0.9, F, false);
  paint(fg, (p, n) => { const k = (0.55 + 0.45 * smooth(-22, -13, p.y)) * (0.8 + 0.3 * fbm2(p.x * 0.2, p.z * 0.2, 2)); return [k, k, k * 1.05]; });
  const fm = new THREE.Mesh(fg, M.caveFloor); fm.receiveShadow = true; S.group.add(fm);
  const cg = surfaceGrid(236, 356, -22, 10, 0.75, F, false); S.solid(cg, null, SURF.stone);
  const ceil = surfaceGrid(232, 360, -34, 13, 1.4, caveCeil, true);
  paint(ceil, (p) => { const k = 0.5 + 0.3 * fbm2(p.x * 0.15, p.z * 0.15, 2); return [k, k, k * 1.1]; });
  const cm = new THREE.Mesh(ceil, M.caveRock); S.group.add(cm);
  // end wall & tunnel mouth dressing
  const rk = [rock(71, { detail: 3, sx: 1.1, sy: 1.6, sz: 1.0, cuts: 13, strata: 5 }), rock(72, { detail: 3, sx: 1.0, sy: 1.2, sz: 1.2, cuts: 12 }), rock(73, { detail: 2, sx: 0.8, sy: 2.4, sz: 0.8, cuts: 9, rough: 0.2 })];
  const put = (k, x, y, z, s, solid = false, r = null) => { const m = mat4([x, y, z], r || [rng.range(-0.25, 0.25), rng.range(0, TAU), rng.range(-0.25, 0.25)], s); S.add(M.caveRock, rk[k], m); if (solid) S.solid(rk[k], m); };
  for (let i = 0; i < 16; i++) put(i % 2, 357 + rng.range(-1.5, 3), rng.range(-18, 2), rng.range(-24, 12), rng.range(5, 9), i < 8);
  for (let i = 0; i < 6; i++) put(i % 2, 238 + rng.range(-3, 6), baseY(240) + rng.range(8, 11), rng.range(-12, -4), rng.range(2.5, 4));   // tunnel roof lumps, kept behind the path
  S.soup.wall([[236, 6.6], [356, 6.6]], -45, 20); S.soup.wall([[236, -12], [246, -12]], -45, 20); S.soup.wall([[355, -22], [355, 8]], -45, 20);
  // pillars joining floor and ceiling, stalactites and stalagmites
  for (const [x, z, sc] of [[256, -10.5, 2.6], [283, -11.5, 3.2], [319, -12, 3.0], [348, -10.5, 2.8], [301, -30, 3.4]]) {
    const f = Math.max(F(x, z), -32) - 0.6, c = caveCeil(x, z) + 1.2, Hh = c - f, prof = [];
    for (let i = 0; i <= 14; i++) { const t = i / 14; prof.push([sc * (0.4 + 0.8 * Math.pow(Math.abs(t * 2 - 1), 1.7)), t * Hh]); }
    const g = lathe(prof, 14, { uRep: 4, vRep: Hh / 4 });
    displace(g, (p) => (fbm3(p.x * 0.3 + x, p.y * 0.16, p.z * 0.3, 3) * 1.1 + ridged3(p.x * 0.7, p.y * 0.25 + x, p.z * 0.7, 2) * 0.35 - 0.2) * sc * 0.45);
    g.computeVertexNormals(); ensureColor(g);
    S.add(M.caveRock, g, mat4([x, f, z], [0, x, 0])); S.solid(new THREE.CylinderGeometry(sc * 0.6, sc * 0.75, Hh, 8), mat4([x, f + Hh / 2, z]));
  }
  const stal = [rock(81, { detail: 2, sx: 0.42, sy: 2.2, sz: 0.42, cuts: 6, rough: 0.25 }), rock(82, { detail: 2, sx: 0.3, sy: 2.8, sz: 0.34, cuts: 5, rough: 0.2 })], sm = [[], []];
  for (let i = 0; i < 150; i++) { const x = rng.range(240, 354), z = rng.range(-22, 11), k = rng.int(0, 1), s = rng.range(0.5, 2.2) * (x < 252 ? 0.5 : 1); sm[k].push(mat4([x, caveCeil(x, z) - s * 1.2, z], [Math.PI + rng.range(-0.12, 0.12), rng.range(0, TAU), 0], s)); }
  for (let i = 0; i < 70; i++) { const x = rng.range(240, 354), z = rng.chance(0.5) ? rng.range(-20, -6.5) : rng.range(6.8, 12), y = F(x, z); if (y < -22) continue; const k = rng.int(0, 1), s = z > 0 ? rng.range(0.25, 0.55) : rng.range(0.35, 1.3); sm[k].push(mat4([x, y + s * 1.3, z], [rng.range(-0.1, 0.1), rng.range(0, TAU), 0], s)); }
  stal.forEach((g, k) => S.inst(M.caveRock, g, sm[k], { cast: true }));
  for (let i = 0; i < 60; i++) { const x = rng.range(242, 352), z = rng.range(-18, 11), y = F(x, z); if (y < -22 || (Math.abs(z + 1) < 3.2)) continue; put(rng.int(0, 1), x, y + 0.1, z, rng.range(0.3, 1.2)); }

  // ---------------- giant crystals ----------------
  const big = [
    [259, -12.5, 9, 1.5, BLUE, 7], [268.5, -17, 13, 2.0, VIOLET, 8], [280, -14, 10, 1.6, BLUE, 7], [290, -16.5, 15, 2.4, TEAL, 9], [306, -24, 18, 3.0, VIOLET, 9], [322, -15, 12, 1.9, BLUE, 8],
    [344, -13, 11, 1.8, VIOLET, 7], [251, 8.6, 2.4, 0.5, VIOLET, 5], [283.5, 8.8, 2.8, 0.55, TEAL, 6], [326.5, 9.0, 2.6, 0.55, BLUE, 6], [300, -11.5, 6, 1.0, GOLD, 5], [352, -4, 8, 1.3, TEAL, 6],
  ];
  big.forEach(([x, z, h, r, col, n], i) => {
    const y = Math.max(F(x, z), -30);
    S.add(M.crystal, crystalCluster(100 + i, { n, h, r, color: col, spread: 0.7, tilt: 0.55 }), mat4([x, y, z], [0, i * 1.3, 0]));
    S.solid(new THREE.CylinderGeometry(r * 0.9, r * 1.2, h, 6), mat4([x, y + h / 2, z]), SURF.crystal);
    S.light(x, y + h * 0.4, z + (z < 0 ? 2 : -2), col.getHex(), 13 + h * 0.6, 14 + h, 0.02);
  });
  const smallC = [crystalCluster(201, { n: 5, h: 1.1, r: 0.2, color: BLUE }), crystalCluster(202, { n: 4, h: 0.8, r: 0.16, color: VIOLET }), crystalCluster(203, { n: 6, h: 1.4, r: 0.24, color: TEAL }), crystalCluster(204, { n: 4, h: 0.9, r: 0.18, color: GOLD })], scm = smallC.map(() => []);
  for (let i = 0; i < 170; i++) {
    const x = rng.range(240, 354), z = rng.range(-21, 12), y = F(x, z);
    if (y < -24 || Math.abs(z + 1) < 2.4) continue;
    const k = rng.chance(0.1) ? 3 : rng.int(0, 2);
    scm[k].push(mat4([x, y, z], [rng.range(-0.3, 0.3), rng.range(0, TAU), rng.range(-0.3, 0.3)], z > 5 ? rng.range(0.5, 1.1) : rng.range(0.6, 2.2)));
  }
  for (let i = 0; i < 60; i++) { const x = rng.range(248, 352), z = rng.range(-20, 9), k = rng.int(0, 2); scm[k].push(mat4([x, caveCeil(x, z) + 0.2, z], [Math.PI + rng.range(-0.4, 0.4), rng.range(0, TAU), 0], rng.range(1, 3.2))); }
  smallC.forEach((g, k) => S.inst(M.crystal, g, scm[k], { cast: false }));

  // ---------------- glowing river & falls ----------------
  S.group.add(makeWater({ x0: 256, x1: 282, z0: -36, z1: 18, y: CAVE.river, step: 0.6, depthFn: (x, z) => CAVE.river - F(x, z), flowFn: (x, z) => [0.12, 0.85], shallow: 0x35e6e0, deep: 0x0a3f7a, reflLo: 0x061430, reflHi: 0x5a8cff, emissive: 0x0e6f96, clarity: 1.6, foam: 0.7, spec: 0.5 }));
  S.waters.push({ x0: 256, x1: 282, z0: -36, z1: 18, y: CAVE.river, bed: F });
  const fall = (x, yTop, z, w, yBot) => { const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(V(x + Math.sin(t * 2) * 0.2, lerp(yTop, yBot, Math.pow(t, 1.5)), z + 1.6 * Math.sqrt(t))); } S.group.add(makeWaterfall(pts, (t) => w * (1 + 0.3 * t), { color: 0x9fe8ff, glow: 0x1c9bd0, speed: 1.3 })); };
  fall(264.2, caveCeil(264, -27) + 1, -27.5, 1.7, CAVE.river - 0.1);
  fall(306, caveCeil(306, -19) + 1, -19.5, 2.4, -40);
  fall(311, caveCeil(311, -17) + 1, -17, 1.0, -40);
  S.sounds.push({ pos: V(266, -15, -20), type: 'waterfall', radius: 38 }, { pos: V(270, -16, 0), type: 'stream', radius: 20 }, { pos: V(306, -22, -16), type: 'waterfall', radius: 36 }, { pos: V(300, -14, 0), type: 'drips', radius: 200 });
  S.updaters.push((dt, t, c) => {
    const fx = c.focus.x;
    if (Math.random() < dt * 9 && Math.abs(fx - 266) < 40) c.fx.mist(V(264 + (Math.random() - 0.5) * 4, CAVE.river + 0.3, -25 + Math.random() * 2), 0x9fdcff, 3.6, 0.16, 4);
    if (Math.random() < dt * 7 && Math.abs(fx - 306) < 40) c.fx.mist(V(297 + Math.random() * 18, -24 + Math.random() * 2, -14 + Math.random() * 14), 0x7fb4ff, 7, 0.1, 6);
    if (Math.random() < dt * 5 && fx > 240) c.fx.mist(V(fx + (Math.random() - 0.5) * 40, baseY(fx) + 0.4, -9 + Math.random() * 12), 0x5f86c8, 5, 0.05, 6);
  });
  // suspended walkway over the river
  const wa = V(263.4, F(263.2, -1) + 0.15, -1), wb = V(277.2, F(277.6, -1) + 0.15, -1);
  A.plankBridge(S, wa, wb, { w: 2.0, drop: 0.55, seed: 21 });
  for (const p of [wa, wb]) for (const dz of [-1.2, 1.2]) { S.both(M.caveRock, rk[2], mat4([p.x, p.y + 0.6, p.z + dz], [0, rng.range(0, 6), 0], [0.5, 1.0, 0.5])); }
  S.checkpoints.push({ pos: V(246, F(246, -1) + 0.05, -1), r: 2 }, { pos: V(260.5, F(260.5, -1) + 0.05, -1), r: 2 }, { pos: V(281, F(281, -1) + 0.05, -1), r: 2 });

  // ---------------- glowing flora ----------------
  const gm = [mushroom(14, { capR: 0.22, h: 0.36, cap: C(0.05, 0.4, 0.6), under: C(0.3, 0.95, 1.0), stem: C(0.5, 0.75, 0.9), glow: 1 }), mushroom(15, { capR: 0.14, h: 0.22, cap: C(0.4, 0.15, 0.7), under: C(0.8, 0.5, 1.0), stem: C(0.7, 0.6, 0.9), glow: 1 }), mushroom(16, { capR: 0.5, h: 0.9, cap: C(0.04, 0.35, 0.55), under: C(0.3, 1.0, 0.9), stem: C(0.45, 0.75, 0.85), glow: 1 })], gmm = gm.map(() => []);
  const moon = [flower('moon', 31, {}), flower('moon', 32, {})], mm = [[], []];
  const frn = [fern(21, 1, PAL.cave), fern(22, 1, PAL.cave)], frm = [[], []];
  for (let i = 0; i < 520 * dens; i++) {
    const x = rng.range(238, 354), z = rng.range(-16, 11.5), y = F(x, z);
    if (y < -22 || Math.abs(z + 1) < 1.6 || CAVE.river - y > 0.1) continue;
    const pch = fbm2(x * 0.2, z * 0.2 + 30, 2);
    if (pch < -0.05) continue;
    const q = rng.next();
    if (q < 0.42) gmm[rng.chance(0.08) ? 2 : rng.int(0, 1)].push(mat4([x, y - 0.03, z], [0, 0, 0], rng.range(0.8, 2.2)));
    else if (q < 0.75) mm[rng.int(0, 1)].push(mat4([x, y - 0.02, z], [0, rng.range(0, TAU), 0], rng.range(1, 1.8)));
    else frm[rng.int(0, 1)].push(mat4([x, y, z], [0, rng.range(0, TAU), 0], rng.range(0.6, 1.3)));
  }
  gm.forEach((g, k) => S.inst(M.glowMushroom, g, gmm[k], { cast: false })); moon.forEach((g, k) => S.inst(M.glowPlant, g, mm[k], { cast: false })); frn.forEach((g, k) => S.inst(M.plant, g, frm[k], { cast: false }));
  { // luminous hanging vines
    const c = new Cards(); c.glow = 0.9;
    const pal = { top: C(0.2, 0.9, 0.85), bottom: C(0.05, 0.3, 0.5), core: C(0, 0, 0) };
    for (let i = 0; i < 90; i++) { const x = rng.range(246, 352), z = rng.range(-18, 8); hangVine(c, rng, V(x, caveCeil(x, z) + 0.3, z), rng.range(2.5, 9), pal, { width: 0.26 }); }
    S.add(M.glowLeaf, c.build(), null, { cast: false });
  }

  // ---------------- the resonance chasm ----------------
  const [c0, c1] = CAVE.chasm, PY = baseY(300) + 0.1;
  const stone = (seed) => { const top = lathe([[0, 0], [1.92, 0], [2.02, -0.12], [1.75, -0.55], [1.0, -1.6], [0.28, -2.6], [0, -2.85]], 10, {}); const g = ni(top); g.computeVertexNormals(); const u = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, p.getX(i) * 0.3, p.getZ(i) * 0.3); return ensureColor(g); };
  const mk = (i, x, z, col) => {
    const ring = tintGlow(ni(xform(new THREE.TorusGeometry(1.62, 0.045, 5, 30), { r: [Math.PI / 2, 0, 0], p: [0, 0.02, 0] })), col, 1);
    const glyph = xform(tintGlow(runeGlyph(40 + i, 0.9), col, 1), { r: [-Math.PI / 2, 0, 0], p: [0, 0.02, 0] });
    const shard = tintGlow(merge([0, 1, 2].map((k) => ni(xform(new THREE.OctahedronGeometry(0.22, 0), { s: [0.7, 2, 0.7], p: [Math.cos(k * 2.1) * 0.6, -1.9 - (k % 2) * 0.3, Math.sin(k * 2.1) * 0.6], r: [0.3 * k, 0, 0.25] })))), col, 1);
    const pl = platform(S, { parts: [[M.caveRock, stone(i)], [M.runeGlow, merge([ring, glyph])], [M.crystal, shard]], coll: new THREE.CylinderGeometry(2.0, 1.6, 1.2, 12).translate(0, -0.6, 0), a: V(x, PY - 22, z), b: V(x, PY, z), speed: 5.5, mode: 'once', bob: 0.07, surf: SURF.stone,
      onUpdate: (api, dt, t, c) => { if (api.active && api.t < 1 && Math.random() < dt * 40) c.fx.trail(V(x + (Math.random() - 0.5) * 3, api.object.position.y - 1, z + (Math.random() - 0.5) * 3), col, 0.14); },
      onArrive: (g) => { g.fx.burst(V(x, PY, z), col, 40, 3, 0.2, 1.2); g.cam.shake(0.2); g.sfx('thud', V(x, PY, z)); } });
    return pl;
  };
  const cols = [0x55c8ff, 0xb48cff, 0xffc060];
  const p1 = mk(0, c0 + 1.3, -0.6, cols[0]), p2 = mk(1, c0 + 7.9, 0.9, cols[1]), p3 = mk(2, c0 + 14.4, -0.5, cols[2]);
  ctx.debugCave = { p1, p2, p3 };
  const woke = [];
  const chime = (i, pl) => (g) => { pl.active = true; woke.push(i); if (woke.length === 3) { g.after(1.6, () => { g.sfx('chord', V(306, PY, 0)); g.ui.toast('The cavern sings'); g.flags.resonance = true; }); } else g.ui.toast(['A stone answers the first voice', 'A second voice joins', ''][woke.length - 1]); };
  crystalSwitch(S, mat4([c0 - 3.4, F(c0 - 3.4, 1.8), 1.8]), { color: cols[0], h: 1.1, size: 1.1, note: 0, radius: 9.5, onWake: chime(0, p1) });
  // the second and third crystals stand on rock spires rising out of the chasm
  const spire = (x, z, top) => { S.add(M.caveRock, rk[2], mat4([x, top - 8.4, z], [0, x, 0], [1.5, 3.6, 1.5])); return mat4([x, top, z]); };
  crystalSwitch(S, spire(c0 + 5.6, -5.6, PY + 0.6), { color: cols[1], h: 0.6, size: 1.1, note: 2, radius: 8.5, pedestal: false, onWake: chime(1, p2) });
  crystalSwitch(S, spire(c0 + 12.2, 5.4, PY + 0.4), { color: cols[2], h: 0.6, size: 1.1, note: 4, radius: 8.5, pedestal: false, onWake: chime(2, p3) });
  S.triggers.push({ test: (p) => p.x > c0 - 7 && p.x < c0 && !p1.active, fn: (g) => g.ui.hint('cast') });
  S.checkpoints.push({ pos: V(c0 - 2.2, F(c0 - 2.2, -0.6) + 0.05, -0.6), r: 1.6 }, { pos: V(c1 + 2.6, F(c1 + 2.6, -0.6) + 0.05, -0.6), r: 1.8 });
  // ancient piers of a bridge long gone
  for (const [x, sgn] of [[c0 - 0.6, 1], [c1 + 0.6, -1]]) for (const z of [-3.4, 2.2]) { A.column(S, mat4([x, F(x - sgn * 0.6, z) - 0.2, z]), { h: 4.2, r: 0.5, broken: z < 0 ? 0.7 : 0, mat: M.carvedClean }); }
  wisp(S, c0 + 7.9, PY + 3.3, 0.9);
  wisp(S, 271, CAVE.river + 2.3, 7.6, true);
  for (const [x, z] of [[269.2, 5.0], [270.4, 6.6], [271.2, 8.2]]) S.both(M.caveRock, rk[1], mat4([x, CAVE.river - 0.25, z], [0, x, 0], [0.75, 0.5, 0.75]));
  wisp(S, 250.5, F(250.5, -7.5) + 3.2, -7.5);
  S.both(M.caveRock, rk[1], mat4([250.5, F(250.5, -7.5) + 0.5, -7.5], [0, 1, 0], [1.6, 1.2, 1.4])); S.both(M.caveRock, rk[1], mat4([248.6, F(248.6, -6) + 0.1, -6], [0, 2, 0], [1.0, 0.6, 1.0]));

  // ---------------- sanctuary of the Heartstone ----------------
  const HP = CAVE.heart, GY = -13.4;
  S.both(M.carvedClean, merge([lathe([[6.6, 0], [6.6, 0.25], [6.0, 0.25], [6.0, 0.5], [5.4, 0.5], [5.4, 0.75], [0, 0.75]], 40, { uRep: 10 })].map(ni)), mat4([HP.x, GY - 0.02, HP.z]));
  { const g = tintGlow(merge([ni(xform(new THREE.TorusGeometry(4.6, 0.05, 5, 60), { r: [Math.PI / 2, 0, 0] })), ni(xform(new THREE.TorusGeometry(2.2, 0.04, 5, 40), { r: [Math.PI / 2, 0, 0] })), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => xform(runeGlyph(60 + i, 0.6), { r: [-Math.PI / 2, 0, 0], p: [Math.sin(i * TAU / 8) * 3.4, 0, Math.cos(i * TAU / 8) * 3.4] }))]), 0xffc060, 1); S.add(M.runeGlow, g, mat4([HP.x, GY + 0.75, HP.z]), { cast: false }); }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.39, x = HP.x + Math.sin(a) * 5.0, z = HP.z + Math.cos(a) * 5.0, front = Math.cos(a) > 0.5;
    A.column(S, mat4([x, GY + 0.72, z]), { h: front ? 2.4 : 7.2, r: 0.42, broken: front ? 0.9 : (i === 5 ? 0.6 : 0), mat: M.carvedClean, solid: !front });
    if (!front && i !== 5 && i !== 4) { const a2 = ((i + 1) / 8) * TAU + 0.39; if (Math.cos(a2) <= 0.5) S.add(M.carvedClean, box(4.3, 0.55, 0.9, 0.05), mat4([HP.x + Math.sin((a + a2) / 2) * 4.62, GY + 8.2, HP.z + Math.cos((a + a2) / 2) * 4.62], [0, (a + a2) / 2 + Math.PI / 2, 0])); }
  }
  A.archWall(S, mat4([HP.x - 9.4, GY - 0.5, HP.z + 1.6], [0, Math.PI / 2, 0]), { w: 5.4, h: 6.3, t: 1.0, aw: 3.4, ah: 5.0, mat: M.carvedClean, trim: M.carvedClean });
  A.statue(S, mat4([HP.x - 8.2, GY - 0.1, HP.z - 5.4], [0, 1.2, 0]), { h: 3.4, seed: 21, mat: M.carvedClean });
  A.statue(S, mat4([HP.x + 8.6, GY - 0.1, HP.z - 4.6], [0, -1.0, 0]), { h: 3.4, seed: 22, mat: M.carvedClean });
  for (const [dx, dz] of [[-6.8, 3.6], [6.8, 3.4], [-3.2, -6.6], [3.6, -6.4]]) A.lanternPost(S, mat4([HP.x + dx, F(HP.x + dx, HP.z + dz) - 0.05, HP.z + dz]), { h: 2.4, lit: 1, color: 0x7fd8ff, intensity: 6, dist: 9 });
  // the Heartstone
  S.both(M.carvedClean, lathe([[1.0, 0], [1.05, 0.2], [0.6, 0.4], [0.45, 1.0], [0.7, 1.25], [0.8, 1.35]], 12), mat4([HP.x, GY + 0.75, HP.z]));
  const hmat = new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffb85a, emissiveIntensity: 0.5, roughness: 0.12, flatShading: true, envMapIntensity: 2.5 }); enhance(hmat, { rim: 1.4 });
  const heart = new THREE.Group();
  heart.add(new THREE.Mesh(ensureColor(xform(new THREE.OctahedronGeometry(0.62, 0), { s: [0.78, 1.55, 0.78] })), hmat));
  for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + 0.4; heart.add(new THREE.Mesh(ensureColor(xform(new THREE.OctahedronGeometry(0.2, 0), { s: [0.7, 1.7, 0.7], p: [Math.cos(a) * 0.72, -0.25 + (i % 2) * 0.4, Math.sin(a) * 0.72] })), hmat)); }
  heart.position.set(HP.x, HP.y + 1.0, HP.z); S.group.add(heart);
  const hrings = [0, 1].map((i) => { const m = new THREE.Mesh(ensureColor(new THREE.TorusGeometry(1.25 + i * 0.3, 0.03, 6, 48)), M.gold); m.position.copy(heart.position); S.group.add(m); return m; });
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTex(), color: 0xffc070, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false })); halo.position.copy(heart.position); halo.scale.setScalar(5); S.group.add(halo);
  const hsrc = S.light(HP.x, HP.y + 1.2, HP.z, 0xffb85a, 22, 24, 0.02); hsrc.on = 0.25;
  const beam = new Shafts(); beam.add(V(HP.x, HP.y + 1.4, HP.z), V(0, 1, 0), 26, 0.5, 2.4, 0xffc070, 1.0); beam.add(V(HP.x, HP.y + 1.4, HP.z), V(0.05, 1, 0.02), 26, 0.2, 0.9, 0xfff0c8, 1.4);
  const beamMesh = beam.build(0); S.group.add(beamMesh);
  // cool shafts from cracks in the ceiling
  const sh = new Shafts();
  for (const [x, z, r, i] of [[258, -3, 1.6, 1], [274, -6, 2.2, 1.2], [290, 2, 1.4, 0.9], [306, -4, 2.6, 1.2], [324, 0, 1.6, 1], [346, -6, 2.0, 1]]) { const d = V(0.12, -0.95, 0.28).normalize(); const len = 34; sh.add(V(x, baseY(x), z).addScaledVector(d, -len), d, len + 2, r * 0.4, r * 1.3, 0x7fb8ff, 0.2 * i); }
  const shMesh = sh.build(1); S.group.add(shMesh); S.shafts = shMesh;
  const api = { awake: false, v: 0, pos: heart.position.clone(), radius: 9, enabled: true };
  api.onCast = (g) => { if (api.awake) return false; api.awake = true; g.sfx('heart', api.pos); g.fx.burst(api.pos, 0xffc070, 80, 5, 0.26, 1.8); g.cam.shake(0.3); g.cinematic('ending'); return true; };
  S.castables.push(api); ctx.heartstone = api;
  S.triggers.push({ test: (p) => Math.hypot(p.x - HP.x, p.z - HP.z) < 5.2 && !api.awake, fn: (g) => { g.ui.toast('The Heartstone sleeps. Offer it your light'); g.ui.hint('cast'); } });
  S.updaters.push((dt, t, c) => {
    api.v = lerp(api.v, api.awake ? 1 : 0, Math.min(1, dt * 0.6));
    hmat.emissiveIntensity = 0.5 + Math.sin(t * 1.4) * 0.15 + api.v * 5.5; hsrc.on = 0.25 + api.v * 0.9; halo.material.opacity = 0.25 + api.v * 0.5; halo.scale.setScalar(5 + api.v * 5 + Math.sin(t * 1.4) * 0.3);
    heart.position.y = HP.y + 1.0 + Math.sin(t * 0.9) * 0.12 + api.v * 0.5; heart.rotation.y += dt * (0.25 + api.v * 0.9);
    hrings.forEach((r, i) => { r.position.copy(heart.position); r.rotation.x += dt * (0.3 + api.v) * (i ? 1 : -0.8); r.rotation.y += dt * (0.22 + api.v * 0.7); });
    beamMesh.material.uniforms.uPower.value = api.v * 0.55;
    if (api.awake && Math.random() < dt * 30) c.fx.rise(V(HP.x, GY + 0.8, HP.z), 0xffc070, 1, 4.5, 1.6, 0.12);
    G.uGlow.value = 1 + api.v * 0.9 + (c.game.flags.resonance ? 0.3 : 0);
  });
  S.checkpoints.push({ pos: V(HP.x - 7.4, GY + 0.05, HP.z + 1.6), r: 2 });

  // ---------------- living air ----------------
  S.fields.push(
    makeField({ count: 240, box: [46, 18, 26], color: 0x7fe6ff, color2: 0xc89cff, size: 0.09, speed: 0.3, mode: 'spores', power: 2.0, seed: 31 }),
    makeField({ count: 60, box: [44, 10, 22], color: 0x9fffe8, color2: 0xffd27a, size: 0.14, speed: 0.4, mode: 'fireflies', power: 2.4, seed: 32 }),
  );

  // ---------------- camera direction ----------------
  S.camKeys.push(
    { x: 240, dist: 12.5, pitch: 0.1, yaw: -0.2, fov: 42, lift: 1.5, z0: -1, zf: 0.4 },
    { x: 252, dist: 17, pitch: 0.1, yaw: -0.22, fov: 46, lift: 2.6, z0: -1.5, zf: 0.4 },
    { x: 270, dist: 20, pitch: 0.12, yaw: 0.0, fov: 46, lift: 2.8, z0: -2, zf: 0.4 },
    { x: 290, dist: 18, pitch: 0.12, yaw: -0.12, fov: 46, lift: 2.4, z0: -1.5, zf: 0.4 },
    { x: 306, dist: 21, pitch: 0.17, yaw: 0.0, fov: 46, lift: 1.6, z0: -1, zf: 0.4 },
    { x: 322, dist: 17, pitch: 0.13, yaw: -0.2, fov: 44, lift: 2.6, z0: -1.5, zf: 0.4 },
    { x: 337, dist: 15.5, pitch: 0.15, yaw: 0.0, fov: 44, lift: 2.9, z0: -2, zf: 0.4 },
    { x: 352, dist: 15, pitch: 0.14, yaw: 0.2, fov: 44, lift: 2.6, z0: -2, zf: 0.4 },
  );
  S.kill = (x) => (x > c0 - 2 && x < c1 + 2 ? -27 : -60);
}
