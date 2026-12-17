// Environment A — The Emerald Enchanted Forest (terrain, water, flora, atmosphere).
import * as THREE from 'three';
import { RNG, lerp, smooth, fbm2, noise2, TAU, mat4, clamp, setAttr } from '../core/util.js';
import { M, TEX } from '../gfx/materials.js';
import { rock, blob, tube } from '../gen/geo.js';
import { giantTree, smallTree, bush, fern, broadleaf, grassTuft, flower, mushroom, PAL, logGeo } from '../gen/flora.js';
import { makeWater, makeWaterfall } from '../gfx/water.js';
import { Shafts } from '../gfx/shafts.js';
import { makeField } from '../gfx/particles.js';
import { SURF } from '../systems/physics.js';
import { G } from '../gfx/materials.js';

export const WATER_Y = -2.2;
export const UPPER_WATER_Y = 7.2;
export const MOAT_Y = -7.0;

const PATHS = [
  [[-16, 0, 0], [8, 0, 0], [20, -2, 0.4], [30, -4.5, 1.7], [40, -1, 2.4], [47.2, 0.5, 2.5]],
  [[60.8, 0.5, 2.5], [66, 0, 2.6], [78, -1, 2.7], [90, -1, 3.0], [96, -1.5, 3.0]],
  [[124.5, -1, 3.0], [142, 0, 3.0]],
];
const STREAM = [[53, -17, 0], [54, -9, 0], [52.5, -1, 0], [54.5, 7, 0], [57, 19, 0]];
// [ax, az, ah, bx, bz, bh, width, soft] — carved shelves and ramps down to the stream
const SHELVES = [
  [44.3, 4.3, 2.4, 49.2, 5.6, -1.85, 1.1, 1.2], [58.2, 5.6, -1.85, 63.6, 4.3, 2.5, 1.1, 1.2],
  [49.2, 5.6, -1.85, 48.6, -11.5, -1.85, 0.9, 1.1], [58.2, 5.6, -1.85, 57.8, -10, -1.85, 0.9, 1.1],
  [48.6, -11.5, -1.85, 47.6, -16.2, -1.85, 0.9, 1.1],
];
const ALCOVE = [[47.6, -16.2, -1.85, 49.6, -19.8, -1.8, 1.0, 0.9], [49.6, -19.8, -1.8, 56.2, -19.8, -1.8, 1.3, 0.8]];

function polyDist(P, x, z) {
  let best = 1e9, bh = 0, bt = 0, bi = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const ax = P[i][0], az = P[i][1], bx = P[i + 1][0], bz = P[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; bh = lerp(P[i][2], P[i + 1][2], t * t * (3 - 2 * t)); bt = t; bi = i; }
  }
  return [best, bh, bi, bt];
}
const win = (x, a, b, s) => smooth(a - s, a + s, x) * (1 - smooth(b - s, b + s, x));
function segOp(h, x, z, s) {
  const dx = s[3] - s[0], dz = s[4] - s[1];
  const t = clamp(((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz), 0, 1);
  const d = Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t);
  return lerp(h, lerp(s[2], s[5], t), 1 - smooth(s[6], s[6] + s[7], d));
}

/** Distance to the nearest walkable path (for dirt blending and flora masks). */
export function pathDist(x, z) {
  let d = 1e9;
  for (const P of PATHS) d = Math.min(d, polyDist(P, x, z)[0]);
  for (const s of SHELVES) d = Math.min(d, polyDist([[s[0], s[1], 0], [s[3], s[4], 0]], x, z)[0] + 0.6);
  return d;
}

export function forestHeight(x, z) {
  // rolling natural ground, hills rising behind, falling away toward the camera
  let h = smooth(16, 40, x) * 2.4 + smooth(64, 92, x) * 0.6;
  h += fbm2(x * 0.055 + 3.1, z * 0.055 + 1.7, 4) * 2.4 * (0.22 + 0.78 * smooth(3, 13, Math.abs(z + 1)));
  h += Math.pow(smooth(-13, -44, z), 1.2) * 10;
  h -= smooth(7.5, 15, z) * 2.2;
  for (const P of PATHS) { const [d, ph] = polyDist(P, x, z); h = lerp(h, ph + noise2(x * 0.35, z * 0.35) * 0.05, 1 - smooth(1.5, 4.6, d)); }
  h = lerp(h, 0.0, (1 - smooth(8, 13.5, Math.hypot(x - 4, z + 2))) * 0.9);
  h = lerp(h, 2.7, win(x, 66, 90, 3) * win(z, -9, 5.5, 2.5));
  h = lerp(h, 3.0, win(x, 126, 141, 2.5) * win(z, -8, 6, 2.5));
  // stream gorge
  const front = smooth(-19.6, -17.6, z);
  const sd = polyDist(STREAM, x, z)[0] + noise2(x * 0.42 + 3, z * 0.42) * 1.25 + noise2(x * 1.3, z * 1.3 + 7) * 0.3;
  h = lerp(h, -3.0 + noise2(x * 0.5, z * 0.5) * 0.12, (1 - smooth(2.3, 7.4, sd)) * front);
  h = lerp(h, -3.8, (1 - smooth(3.4, 6.2, Math.hypot(x - 53, z + 14.2))) * front);
  for (const s of SHELVES) h = segOp(h, x, z, s);
  // waterfall cliff + upper stream notch
  const cw = smooth(-17.3, -18.7, z) * win(x, 41, 66, 3.5);
  h = lerp(h, Math.max(h, 7.7 + fbm2(x * 0.15, z * 0.15, 3) * 0.8), cw);
  h = lerp(h, 6.7, (1 - smooth(1.2, 2.8, Math.abs(x - 53 - 1.5 * Math.sin((z + 18) * 0.2)))) * smooth(-17.9, -19.2, z) * (1 - smooth(-40, -50, z)));
  for (const s of ALCOVE) h = segOp(h, x, z, s);
  // ravine beneath the canopy walk
  h = lerp(h, -10 + fbm2(x * 0.11, z * 0.11, 3) * 1.6, win(x, 96.5, 124.5, 2.2) * (1 - smooth(-24, -33, z)));
  // castle moat chasm
  h = lerp(h, -12 + noise2(x * 0.2, z * 0.2) * 0.8, win(x, 142.2, 153.4, 0.9) * (1 - smooth(-30, -38, z)));
  h = lerp(h, 3.0, smooth(153.4, 154.6, x) * (1 - smooth(-30, -38, z)));
  return h;
}

function buildTerrain(stage) {
  const x0 = -36, x1 = 160, z0 = -54, z1 = 19, step = 0.62;
  const nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step);
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2), col = new Float32Array((nx + 1) * (nz + 1) * 3);
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const k = j * (nx + 1) + i, x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz, h = forestHeight(x, z);
    pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    uv[k * 2] = 1 - smooth(0.7, 2.3, pathDist(x, z));
    const n = 0.86 + 0.28 * fbm2(x * 0.09 + 9, z * 0.09, 3) ;
    const deep = (0.5 + 0.5 * smooth(-9, 0.5, h)) * (1 - 0.45 * smooth(-12, -22, z)) * (1 - 0.3 * smooth(9, 14, z));
    const warm = 0.5 + 0.5 * noise2(x * 0.04 + 5, z * 0.04);
    col[k * 3] = n * deep * (0.92 + 0.2 * warm); col[k * 3 + 1] = n * deep; col[k * 3 + 2] = n * deep * (1.05 - 0.2 * warm);
  }
  const idx = new Uint32Array(nx * nz * 6);
  let q = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, M.terrain);
  mesh.receiveShadow = true; mesh.castShadow = true;
  stage.group.add(mesh);
  // collision: only the playable band (keeps the BVH lean)
  const cg = new THREE.BufferGeometry();
  const cpos = [], cs = 0.62;
  const cx0 = -20, cx1 = 158, cz0 = -24, cz1 = 9;
  const cnx = Math.ceil((cx1 - cx0) / cs), cnz = Math.ceil((cz1 - cz0) / cs);
  const hh = new Float32Array((cnx + 1) * (cnz + 1));
  for (let j = 0; j <= cnz; j++) for (let i = 0; i <= cnx; i++) hh[j * (cnx + 1) + i] = forestHeight(cx0 + i * cs, cz0 + j * cs);
  const dirtPos = [], grassPos = [];
  for (let j = 0; j < cnz; j++) for (let i = 0; i < cnx; i++) {
    const xa = cx0 + i * cs, za = cz0 + j * cs, xb = xa + cs, zb = za + cs;
    const a = hh[j * (cnx + 1) + i], b = hh[j * (cnx + 1) + i + 1], c = hh[(j + 1) * (cnx + 1) + i], d = hh[(j + 1) * (cnx + 1) + i + 1];
    const arr = pathDist(xa, za) < 1.6 ? dirtPos : grassPos;
    arr.push(xa, a, za, xa, c, zb, xb, b, za, xb, b, za, xa, c, zb, xb, d, zb);
  }
  cg.setAttribute('position', new THREE.Float32BufferAttribute(grassPos, 3));
  stage.solid(cg, null, SURF.grass);
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(dirtPos, 3));
  stage.solid(dg, null, SURF.dirt);
}

function buildWater(stage) {
  const flow = (x, z) => {
    const r = polyDist(STREAM, x, z), i = r[2];
    const dx = STREAM[i + 1][0] - STREAM[i][0], dz = STREAM[i + 1][1] - STREAM[i][1], l = Math.hypot(dx, dz);
    const k = z < -10 ? 0.35 : 1.0;
    return [dx / l * k, dz / l * k];
  };
  const stream = makeWater({ x0: 41, x1: 67, z0: -18.6, z1: 19, y: WATER_Y, step: 0.5, depthFn: (x, z) => WATER_Y - forestHeight(x, z), flowFn: flow, shallow: 0x2f9a86, deep: 0x093a4e, reflLo: 0x1d4a2a, reflHi: 0xcdeaff, clarity: 1.25 });
  stage.group.add(stream);
  const upper = makeWater({ x0: 48, x1: 58, z0: -50, z1: -18.1, y: UPPER_WATER_Y, step: 0.6, depthFn: (x, z) => (z > -18.4 ? 0.3 : UPPER_WATER_Y - forestHeight(x, z)), flowFn: () => [0, 1.2], shallow: 0x4fd6c0, deep: 0x136078, clarity: 2.2 });
  stage.group.add(upper);
  const moat = makeWater({ x0: 140.5, x1: 155.5, z0: -38, z1: 19, y: MOAT_Y, step: 0.8, depthFn: (x, z) => MOAT_Y - forestHeight(x, z), flowFn: () => [0, 0.12], shallow: 0x2a8f8a, deep: 0x06283a, reflLo: 0x1b3a3a, reflHi: 0xb8d8f0, clarity: 0.9, foam: 0.5 });
  stage.group.add(moat);
  // the great waterfall
  const pts = [];
  for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector3(53 + Math.sin(t * 2) * 0.15, lerp(UPPER_WATER_Y + 0.05, WATER_Y - 0.1, Math.pow(t, 1.7)), -18.25 + 1.5 * Math.sqrt(t))); }
  const fall = makeWaterfall(pts, (t) => 1.5 + 0.45 * t, { color: 0xd6f0ff, speed: 1.5 });
  stage.group.add(fall);
  stage.waters.push({ x0: 41, x1: 67, z0: -18.6, z1: 19, y: WATER_Y, bed: forestHeight }, { x0: 140.5, x1: 155.5, z0: -38, z1: 19, y: MOAT_Y, bed: forestHeight });
  stage.kill = (x) => (x > 95 && x < 126 ? -6.5 : -30);
  stage.sounds.push({ pos: new THREE.Vector3(53, -1, -15), type: 'waterfall', radius: 34 }, { pos: new THREE.Vector3(54, -2, 2), type: 'stream', radius: 22 });
  stage.updaters.push((dt, t, ctx) => {
    if (Math.random() < dt * 14 && Math.abs(ctx.focus.x - 53) < 40) {
      ctx.fx.mist(new THREE.Vector3(53 + (Math.random() - 0.5) * 3.4, WATER_Y + 0.3, -16.4 + Math.random() * 1.2), 0xe8f6ff, 3.2, 0.2, 3.5);
    }
  });
}

export function buildForest(stage, ctx) {
  const rng = new RNG(2024);
  const dens = ctx.density;
  buildTerrain(stage);
  buildWater(stage);
  const H = forestHeight;

  // ---------------- giant trees ----------------
  const trees = [];
  const plant = (x, z, o = {}) => {
    const y = H(x, z) - (o.sink || 0);
    const t = giantTree(o.seed || Math.round(x * 13 + z * 7 + 500), { ...o, ground: (lx, lz) => H(x + lx, z + lz) - y - (o.sink || 0) * 0 });
    const m = mat4([x, y, z]);
    const far = o.far;
    stage.add(far ? M.barkFar : M.bark, t.bark, m, { cast: !o.noCast });
    stage.add(far ? M.leafStill : M.leaf, t.leaves, m, { cast: !far });
    stage.add(M.canopyCore, t.core, m, { cast: !far });
    if (o.solid !== false && !far) {
      const cg = new THREE.CylinderGeometry(t.r * 0.95, t.r * 1.45, 9, 10);
      stage.solid(cg, mat4([x, y + 4, z]), SURF.wood);
    }
    trees.push({ x, z, r: t.r, y, trunkAt: t.trunkAt });
    return { ...t, x, y, z };
  };
  // hero trees: back row, by the path, and foreground framing trunks
  const hero = [
    [-9, -12, { r: 1.7, h: 25, lowBranch: 0.3 }], [4, -13.5, { r: 2.1, h: 28, pal: PAL.gold, lowBranch: 1.2 }], [17, -11.5, { r: 1.5, h: 23, pal: PAL.spring }],
    [28, -14, { r: 1.9, h: 27, lowBranch: 1.4 }], [38.5, -11.5, { r: 1.6, h: 24, pal: PAL.teal }],
    [44, -24, { r: 1.7, h: 22, pal: PAL.spring }], [63.5, -24.5, { r: 1.9, h: 24 }],
    [69, -12.5, { r: 1.8, h: 26, pal: PAL.spring, lowBranch: 1.3 }], [81, -13, { r: 1.6, h: 24, pal: PAL.blossom, lowBranch: 1.0 }], [92.5, -12, { r: 1.7, h: 25 }],
    [131, -11.5, { r: 1.7, h: 25, pal: PAL.spring, lowBranch: 1.2 }], [140, -13, { r: 1.5, h: 22, pal: PAL.gold }],
    // near the path
    [12.5, -6.6, { r: 1.5, h: 23, lowBranch: 0.6 }], [33, -8.2, { r: 2.2, h: 29, pal: PAL.teal }], [20.4, 6.4, { r: 1.25, h: 21, pal: PAL.spring }],
    [72.5, -7.6, { r: 1.4, h: 22 }], [86.5, 4.6, { r: 1.2, h: 20, pal: PAL.spring }],
    // foreground framing
    [-5, 10.5, { r: 1.5, h: 22, roots: 5 }], [15, 11.5, { r: 1.3, h: 21 }], [37, 10.5, { r: 1.6, h: 24, pal: PAL.teal }], [67, 11, { r: 1.5, h: 22 }], [127.5, 11, { r: 1.4, h: 22, pal: PAL.spring }],
    // ravine trees (rise from the depths; carry the canopy walk)
    [100, -3.2, { r: 1.75, h: 36, seed: 9001, lean: 0.015, branches: 6 }], [110.5, 1.8, { r: 1.7, h: 38, seed: 9002, lean: 0.015, pal: PAL.spring, branches: 6 }], [122, -2.2, { r: 1.75, h: 36, seed: 9003, lean: 0.015, branches: 6 }],
    [105, -13, { r: 1.6, h: 38, pal: PAL.teal }], [116.5, -12, { r: 1.8, h: 40 }], [108, 11.5, { r: 1.4, h: 33, pal: PAL.spring }], [119, 12, { r: 1.3, h: 31 }],
  ];
  for (const [x, z, o] of hero) plant(x, z, o);
  // background ranks, climbing the hills
  for (let i = 0; i < 64 * (0.6 + 0.4 * dens); i++) {
    const x = rng.range(-34, 158), z = rng.range(-52, -19);
    if (x > 45 && x < 61 && z > -50) continue; // keep the upper stream clear
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 5.5)) continue;
    plant(x, z, { r: rng.range(1.0, 1.9), h: rng.range(20, 32), far: true, detail: 0.6, cardsPerPuff: 26, cardSize: 1.5, vines: 0, roots: 4, branches: 4, pal: rng.pick([PAL.emerald, PAL.emerald, PAL.spring, PAL.teal, PAL.gold, PAL.blossom]), seed: 3000 + i });
  }
  // understory: slender young trees whose canopies fill the frame at several depths
  const smallPal = [PAL.emerald, PAL.spring, PAL.emerald, PAL.teal, PAL.gold, PAL.blossom, PAL.violet];
  const smalls = smallPal.map((p, i) => smallTree(700 + i, { pal: p }));
  const smM = smalls.map(() => []);
  for (let i = 0; i < 150; i++) {
    const back = rng.chance(0.8);
    const x = rng.range(-30, 156), z = back ? rng.range(-38, -9.5) : rng.range(8.5, 14);
    if (H(x, z) < -1.5 || (x > 45 && x < 61 && z < -17) || (x > 141 && x < 154)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < t.r * 2.2)) continue;
    const k = rng.chance(0.22) ? rng.int(4, 6) : rng.int(0, 3), s = rng.range(0.8, 1.5) * (back ? 1 + smooth(-12, -35, z) * 0.6 : 0.62);
    smM[k].push(mat4([x, H(x, z), z], [0, rng.range(0, TAU), 0], s));
  }
  smalls.forEach((t, k) => { stage.inst(M.barkFar, t.bark, smM[k], { cast: true }); stage.inst(M.leaf, t.leaves, smM[k], { cast: true }); stage.inst(M.canopyCore, t.core, smM[k], { cast: true }); });
  ctx.forestTrees = trees;

  // ---------------- rocks ----------------
  const rockVar = [rock(11, { detail: 2, sy: 0.7 }), rock(12, { detail: 2, sx: 1.3, sy: 0.6, cuts: 9 }), rock(13, { detail: 3, sy: 1.0, sx: 0.9, cuts: 10 }), rock(14, { detail: 2, sy: 0.55, sz: 1.4 }), rock(15, { detail: 3, sx: 1.1, sy: 1.3, sz: 0.9, cuts: 12, strata: 5 })];
  const rockM = rockVar.map(() => []);
  const placeRock = (x, z, s, k, solid = false, yOff = 0, rot = null) => {
    const m = mat4([x, H(x, z) + s * 0.15 + yOff, z], rot || [rng.range(-0.25, 0.25), rng.range(0, TAU), rng.range(-0.25, 0.25)], typeof s === 'number' ? s * rng.range(0.85, 1.15) : s);
    rockM[k].push(m);
    if (solid) stage.solid(rockVar[k], m, SURF.stone);
  };
  for (let i = 0; i < 150; i++) {
    const x = rng.range(-18, 154), z = rng.chance(0.5) ? rng.range(-13, -7.5) : rng.range(6.2, 12);
    if (H(x, z) < -4) continue;
    placeRock(x, z, rng.range(0.35, 1.3), rng.int(0, 4), false);
  }
  for (let i = 0; i < 46; i++) { // pebbles & small stones in the play band
    const x = rng.range(-12, 142), z = rng.range(-7, 5.5);
    if (pathDist(x, z) < 1.4 || H(x, z) < -4) continue;
    placeRock(x, z, rng.range(0.14, 0.4), rng.int(0, 4), false);
  }
  // gorge + stream dressing: big cliff rocks around the fall, boulders in the water, stepping stones
  const cliffVar = [rock(31, { detail: 3, sx: 1.2, sy: 1.5, sz: 0.9, cuts: 13, strata: 4 }), rock(32, { detail: 3, sx: 1.0, sy: 1.2, sz: 1.1, cuts: 12, strata: 6 })];
  const cliff = (x, y, z, s, k, solid = true) => { const m = mat4([x, y, z], [rng.range(-0.15, 0.15), rng.range(0, TAU), rng.range(-0.15, 0.15)], s); stage.add(M.cliff, cliffVar[k], m); if (solid) stage.solid(cliffVar[k], m, SURF.stone); };
  for (const [x, y, z, s, k] of [[46.2, 2.5, -19.3, 3.6, 0], [49.3, 5.4, -20.6, 2.6, 1], [57.2, 5.2, -20.4, 2.9, 0], [60.5, 2.2, -19.2, 3.8, 1], [53, 8.6, -22.8, 3.0, 1], [43.2, 4.5, -18.8, 2.8, 1], [64, 4.5, -18.6, 3.0, 0], [50.2, 8.1, -19.6, 1.5, 0], [55.9, 8.0, -19.5, 1.6, 1]]) cliff(x, y, z, s, k);
  // roof slab over the hidden alcove behind the falls
  { const m = mat4([53, 3.4, -21.2], [0.1, 0.3, 0.05], [4.6, 2.6, 2.3]); stage.add(M.cliff, cliffVar[0], m); stage.solid(cliffVar[0], m, SURF.stone); }
  for (const [x, z, s, k] of [[51.2, -8, 1.1, 0], [55.6, -4.5, 0.9, 1], [52.2, 2.2, 0.8, 3], [56.2, 9.5, 1.3, 2], [50.6, 12, 1.0, 0], [54.5, -12.5, 0.8, 2]]) placeRock(x, z, s, k, true, -0.1);
  // stepping stones across the stream
  for (const [x, z] of [[50.9, 5.7], [52.4, 5.4], [53.9, 5.9], [55.4, 5.5], [56.8, 5.8]]) {
    const m = mat4([x, WATER_Y - 0.28, z], [0, rng.range(0, TAU), 0], [0.62, 0.55, 0.62]);
    rockM[3].push(m); stage.solid(rockVar[3], m, SURF.stone);
  }
  // ravine + moat edges
  for (let i = 0; i < 40; i++) {
    const side = rng.pick([96.3, 124.8, 142.0, 153.6]), z = rng.range(-22, 14);
    const x = side + rng.range(-0.8, 0.8);
    const m = mat4([x, H(side + (side < 100 || (side > 140 && side < 150) ? -1.5 : 1.5), z) - rng.range(1, 4), z], [rng.range(-0.2, 0.2), rng.range(0, TAU), rng.range(-0.2, 0.2)], rng.range(1.6, 3.2));
    stage.add(M.cliff, cliffVar[i % 2], m);
  }
  rockVar.forEach((g, k) => stage.inst(M.rock, g, rockM[k], { cast: true }));

  // ---------------- fallen log to the hidden grotto ledge ----------------
  // (collision + balance zone are registered in forestProps)

  // ---------------- understory ----------------
  const okGround = (x, z) => { const h = H(x, z); return h > -1.7 && !(x > 96 && x < 125) && !(x > 141.5 && x < 154); };
  const slope = (x, z) => Math.hypot(H(x + 0.4, z) - H(x - 0.4, z), H(x, z + 0.4) - H(x, z - 0.4)) / 0.8;
  // grass
  const tufts = [
    grassTuft(1, { blades: 6, h: 0.34, w: 0.034 }), grassTuft(2, { blades: 5, h: 0.5, w: 0.03, tip: new THREE.Color(0.42, 0.6, 0.1) }),
    grassTuft(3, { blades: 7, h: 0.26, w: 0.04, spread: 0.18 }), grassTuft(4, { blades: 4, h: 0.85, w: 0.028, tip: new THREE.Color(0.5, 0.58, 0.14), spread: 0.08 }),
  ];
  const tm = tufts.map(() => []), tc = tufts.map(() => []);
  const sp = 0.4 / Math.sqrt(dens);
  for (let x = -20; x < 154; x += sp) for (let z = -14; z < 13.5; z += sp) {
    const px = x + rng.range(-0.2, 0.2), pz = z + rng.range(-0.2, 0.2);
    const pd = pathDist(px, pz);
    if (pd < 0.9 + rng.next() * 0.9) continue;
    if (!okGround(px, pz) || slope(px, pz) > 0.75) continue;
    const far = pz < -9 || pz > 8.5;
    if (far && rng.chance(0.55)) continue;
    const patch = fbm2(px * 0.16 + 7, pz * 0.16, 2);
    if (patch < -0.28) continue;
    const k = patch > 0.22 && rng.chance(0.3) ? 3 : rng.int(0, 2);
    const s = rng.range(0.8, 1.5) * (far ? 1.3 : 1);
    tm[k].push(mat4([px, H(px, pz) - 0.02, pz], [0, rng.range(0, TAU), 0], [s, s * rng.range(0.8, 1.3), s]));
    const c = 0.75 + 0.5 * rng.next(), w = noise2(px * 0.07, pz * 0.07);
    tc[k].push(new THREE.Color(c * (1 + 0.25 * w), c, c * (1 - 0.2 * w)));
  }
  tufts.forEach((g, k) => stage.inst(M.grass, g, tm[k], { colors: tc[k], cast: false }));

  // ferns, broadleaf, bushes
  const scatter = (count, fn, zr = [-13, 12]) => { for (let i = 0; i < count; i++) { const x = rng.range(-19, 153), z = rng.range(zr[0], zr[1]); if (okGround(x, z) && pathDist(x, z) > 1.7) fn(x, z); } };
  const fernVar = [fern(1, 1, PAL.emerald), fern(2, 1, PAL.spring), fern(3, 1, PAL.teal), fern(4, 1, PAL.emerald)], fm = fernVar.map(() => []);
  scatter(230 * dens, (x, z) => { const nearTree = trees.some((t) => Math.hypot(t.x - x, t.z - z) < t.r * 3.5); if (nearTree || rng.chance(0.35)) { const s = rng.range(0.55, 1.35); fm[rng.int(0, 3)].push(mat4([x, H(x, z), z], [0, rng.range(0, TAU), 0], s)); } });
  fernVar.forEach((g, k) => stage.inst(M.plant, g, fm[k], { cast: true }));
  const blVar = [broadleaf(1, 0.7, PAL.spring), broadleaf(2, 0.6, PAL.emerald), broadleaf(3, 0.8, PAL.teal)], bm = blVar.map(() => []);
  scatter(150 * dens, (x, z) => { bm[rng.int(0, 2)].push(mat4([x, H(x, z), z], [0, rng.range(0, TAU), 0], rng.range(0.6, 1.4))); });
  blVar.forEach((g, k) => stage.inst(M.plant, g, bm[k], { cast: true }));
  const bushPal = [PAL.emerald, PAL.spring, PAL.teal, PAL.emerald, PAL.blossom, PAL.violet];
  const bushVar = bushPal.map((p, i) => bush(40 + i, 1, p)), bl = bushVar.map(() => []);
  for (let i = 0; i < 120; i++) {
    const x = rng.range(-19, 153), z = rng.chance(0.55) ? rng.range(-14, -8) : rng.range(6.6, 12.5);
    if (!okGround(x, z)) continue;
    const k = rng.chance(0.16) ? rng.int(4, 5) : rng.int(0, 3);
    bl[k].push(mat4([x, H(x, z) - 0.15, z], [0, rng.range(0, TAU), 0], rng.range(0.7, 1.7) * (z > 6 ? 0.75 : 1)));
  }
  bushVar.forEach((b, k) => { stage.inst(M.plant, b.leaves, bl[k], { cast: true }); stage.inst(M.canopyCore, b.core, bl[k], { cast: true }); });

  // flowers in drifts
  const kinds = [
    ['daisy', null], ['daisy', new THREE.Color(1.0, 0.8, 0.25)], ['cup', null], ['cup', new THREE.Color(1.0, 0.62, 0.08)], ['bell', null], ['bell', new THREE.Color(0.7, 0.4, 1.0)],
    ['spike', null], ['spike', new THREE.Color(0.55, 0.5, 1.0)], ['moon', null],
  ];
  const flVar = kinds.map(([t, c], i) => [flower(t, 60 + i, { color: c }), flower(t, 160 + i, { color: c })]);
  const flM = kinds.map(() => [[], []]);
  for (let i = 0; i < 150 * dens; i++) {
    const cx = rng.range(-17, 152), cz = rng.range(-9.5, 8.5);
    if (!okGround(cx, cz) || pathDist(cx, cz) < 1.5) continue;
    let k = rng.int(0, 7);
    const shade = trees.some((t) => Math.hypot(t.x - cx, t.z - cz) < t.r * 2.6);
    if (shade && rng.chance(0.6)) k = 8;
    const n = rng.int(3, 10);
    for (let j = 0; j < n; j++) {
      const a = rng.range(0, TAU), r = rng.range(0, 1.3), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (!okGround(x, z) || pathDist(x, z) < 1.2) continue;
      flM[k][rng.int(0, 1)].push(mat4([x, H(x, z) - 0.01, z], [0, rng.range(0, TAU), 0], rng.range(0.85, 1.6)));
    }
  }
  flVar.forEach((pair, k) => pair.forEach((g, v) => stage.inst(kinds[k][0] === 'moon' ? M.glowPlant : M.flower, g, flM[k][v], { cast: false })));

  // mushrooms
  const C = (r, g, b) => new THREE.Color(r, g, b);
  const mushVar = [
    mushroom(1, { capR: 0.16, h: 0.2 }), mushroom(2, { capR: 0.1, h: 0.14, cap: C(0.5, 0.3, 0.12), spots: false }), mushroom(3, { capR: 0.22, h: 0.3, cap: C(0.8, 0.45, 0.08) }),
  ];
  const glowVar = [
    mushroom(4, { capR: 0.2, h: 0.32, cap: C(0.05, 0.5, 0.55), under: C(0.3, 1.0, 0.9), stem: C(0.5, 0.8, 0.8), glow: 1 }),
    mushroom(5, { capR: 0.13, h: 0.2, cap: C(0.35, 0.15, 0.7), under: C(0.75, 0.5, 1.0), stem: C(0.7, 0.6, 0.9), glow: 1 }),
    mushroom(6, { capR: 0.32, h: 0.5, cap: C(0.04, 0.42, 0.5), under: C(0.35, 1.0, 0.85), stem: C(0.5, 0.8, 0.8), glow: 1 }),
  ];
  const mm = mushVar.map(() => []), gm = glowVar.map(() => []);
  for (const t of trees) {
    if (t.z < -18 || rng.chance(0.25)) continue;
    const n = rng.int(3, 9), glowT = rng.chance(0.45);
    const a0 = rng.range(0, TAU);
    for (let j = 0; j < n; j++) {
      const a = a0 + rng.range(-0.9, 0.9), r = t.r * rng.range(1.5, 2.6), x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
      if (!okGround(x, z)) continue;
      const m = mat4([x, H(x, z) - 0.02, z], [0, 0, 0], rng.range(0.8, 2.2));
      if (glowT) gm[rng.int(0, 2)].push(m); else mm[rng.int(0, 2)].push(m);
    }
    if (glowT && t.z > -13 && t.z < 9) { const a = a0, x = t.x + Math.cos(a) * t.r * 2, z = t.z + Math.sin(a) * t.r * 2; stage.light(x, H(x, z) + 0.7, z, 0x55ffe0, 2.2, 5.5); }
  }
  mushVar.forEach((g, k) => stage.inst(M.mushroom, g, mm[k], { cast: true }));
  ctx.glowMushVar = glowVar; ctx.glowMushM = gm; // forestProps adds grotto clusters then instantiates

  // ---------------- light shafts ----------------
  const sh = new Shafts();
  const ld = G.uSunDir.value.clone().negate();
  for (const [x, z, r, i] of [[2, -3, 1.6, 1.0], [9, 1, 1.0, 0.8], [19, -4, 1.3, 0.9], [27, 0, 0.9, 0.7], [36, -3, 1.5, 1.0], [45, -1, 1.1, 0.8], [53, -9, 2.2, 1.2], [56, 3, 1.4, 0.9], [68, -3, 1.3, 0.9], [77, 1, 1.7, 1.1], [84, -5, 1.1, 0.8], [93, -1, 1.2, 0.8], [104, 0, 1.6, 1.0], [114, -4, 2.0, 1.1], [126, 0, 1.3, 0.9], [136, -3, 1.6, 1.0], [-8, -2, 1.3, 0.8], [61, -12, 1.5, 0.9], [110, 6, 1.2, 0.7]]) {
    const y = Math.max(H(x, z), -2);
    const len = 30, from = new THREE.Vector3(x, y, z).addScaledVector(ld, -len);
    sh.add(from, ld, len + 1.5, r * 0.3, r * 1.15, 0xffdc9a, 0.11 * i);
    sh.add(from.clone().add(new THREE.Vector3(r * 1.3, 0, r * 0.8)), ld, len + 1.5, r * 0.15, r * 0.6, 0xffe6b0, 0.09 * i);
  }
  const shMesh = sh.build(1);
  stage.group.add(shMesh);
  stage.shafts = shMesh;

  // ---------------- living air ----------------
  stage.fields.push(
    makeField({ count: 70, box: [46, 7, 22], color: 0xd8ff60, color2: 0xffe070, size: 0.15, speed: 0.55, mode: 'fireflies', power: 2.6, seed: 3 }),
    makeField({ count: 380, box: [44, 16, 26], color: 0xfff2c0, color2: 0xc8ffd0, size: 0.07, speed: 0.5, mode: 'motes', power: 0.9, seed: 4 }),
    makeField({ count: 46, box: [44, 20, 24], color: 0x7fb83a, color2: 0xe0a030, size: 0.22, speed: 0.75, mode: 'leaves', power: 0.7, seed: 5 }),
  );
  return stage;
}
