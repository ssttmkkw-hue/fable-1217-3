// Environment A — props, ruins, traversal and puzzles of the Emerald Forest:
// the wayshrine, lantern path, balance log, gorge bridge, mossy ruins with the rune
// block puzzle, the vine tower, the canopy walk and the castle drawbridge.
import * as THREE from 'three';
import { RNG, lerp, TAU, mat4, merge, xform, paint, tint, setAttr, ensureColor, smooth } from '../core/util.js';
import { M } from '../gfx/materials.js';
import { rock, tube, box, lathe, plank, sag, Cards } from '../gen/geo.js';
import { ivy, hangVine, logGeo, PAL, mushroom, fern } from '../gen/flora.js';
import * as A from '../gen/arch.js';
import { SURF } from '../systems/physics.js';
import { forestHeight as H, WATER_Y } from './forest.js';
import { wisp, lever, crystalSwitch, platform, pushBlock, pressurePlate, gate, drawbridge, runeGlyph, tintGlow } from '../systems/interact.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ni = (g) => (g.index ? g.toNonIndexed() : g);
export const CASTLE_Y = 3.0;

/** Circular plank deck built around a tree trunk. gaps: [[angle, halfWidth]] where the railing opens. */
function treeDeck(S, c, r0, r1, gaps, seed) {
  const rng = new RNG(seed);
  const n = Math.round((TAU * (r0 + r1) / 2) / 0.46);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, len = r1 - r0 + rng.range(-0.12, 0.16), rm = r0 + len / 2;
    const p = plank(len, (TAU * rm / n) * 1.12, 0.1, rng.int(0, 3));
    const k = rng.range(0.74, 1.05); tint(p, new THREE.Color(k, k * 0.97, k * 0.9));
    S.add(M.wood, p, mat4([c.x + Math.sin(a) * rm, c.y - 0.05 + rng.range(-0.012, 0.012), c.z + Math.cos(a) * rm], [rng.range(-0.02, 0.02), a, rng.range(-0.02, 0.02)]));
  }
  const col = new THREE.CylinderGeometry(r1, r1, 0.24, 20);
  S.solid(col, mat4([c.x, c.y - 0.12, c.z]), SURF.wood);
  // rim beam + diagonal struts
  S.add(M.woodDark, xform(new THREE.TorusGeometry(r1 - 0.06, 0.09, 6, 30), { r: [Math.PI / 2, 0, 0] }), mat4([c.x, c.y - 0.16, c.z]));
  S.add(M.woodDark, xform(new THREE.TorusGeometry(r0 + 0.16, 0.1, 6, 20), { r: [Math.PI / 2, 0, 0] }), mat4([c.x, c.y - 0.18, c.z]));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.3;
    S.add(M.woodDark, tube([V(c.x + Math.sin(a) * (r1 - 0.25), c.y - 0.2, c.z + Math.cos(a) * (r1 - 0.25)), V(c.x + Math.sin(a) * (r0 + 0.5), c.y - 1.2, c.z + Math.cos(a) * (r0 + 0.5)), V(c.x + Math.sin(a) * (r0 - 0.25), c.y - 2.3, c.z + Math.cos(a) * (r0 - 0.25))], 0.085, { radial: 6, seg: 4 }), null);
  }
  // railing with rope, skipping the gaps
  const posts = Math.round(TAU * r1 / 1.5), tops = [];
  const inGap = (a) => gaps.some(([ga, hw]) => { let d = Math.abs(((a - ga + Math.PI * 3) % TAU) - Math.PI); return d < hw; });
  for (let i = 0; i < posts; i++) {
    const a = (i / posts) * TAU;
    if (inGap(a)) { tops.push(null); continue; }
    const x = c.x + Math.sin(a) * (r1 - 0.1), z = c.z + Math.cos(a) * (r1 - 0.1);
    S.add(M.woodDark, tube([V(x, c.y - 0.3, z), V(x, c.y + 0.5, z), V(x + rng.range(-0.03, 0.03), c.y + 1.02, z)], (t) => 0.06 - 0.012 * t, { radial: 6, seg: 3 }), null);
    tops.push(V(x, c.y + 0.95, z));
  }
  const wallPts = [];
  for (let i = 0; i < posts; i++) {
    const a = tops[i], b = tops[(i + 1) % posts];
    if (a && b) {
      S.add(M.rope, tube(sag(a, b, 0.14, 6), 0.022, { radial: 5, seg: 6, vScale: 4 }), null, { cast: false });
      S.add(M.rope, tube(sag(a.clone().setY(a.y - 0.45), b.clone().setY(b.y - 0.45), 0.1, 5), 0.016, { radial: 4, seg: 5, vScale: 4 }), null, { cast: false });
      S.soup.wall([[a.x, a.z], [b.x, b.z]], c.y - 0.2, c.y + 1.6);
    }
  }
}

export function buildForestProps(S, ctx) {
  const rng = new RNG(4242);
  const trees = ctx.forestTrees;
  const lanterns = [];

  // ---------------- world bounds ----------------
  S.soup.wall([[-13, -8.8], [43.2, -8.8], [43.2, -21.9], [62.8, -21.9], [62.8, -8.8], [160, -8.8]], -20, 45);
  S.soup.wall([[-13, 7.0], [160, 7.0]], -20, 45);
  S.soup.wall([[-13, -8.8], [-13, 7.0]], -20, 45);

  // ---------------- the wayshrine ----------------
  const sx = 6.2, sz = -4.4, sy = H(sx, sz);
  S.add(M.stoneBlock, merge([lathe([[2.5, 0], [2.5, 0.16], [2.1, 0.16], [2.1, 0.3], [0.0, 0.3]], 26, { uRep: 4 }), lathe([[1.0, 0.3], [1.0, 0.42], [0.9, 0.44], [0, 0.44]], 18)].map(ni)), mat4([sx, sy - 0.04, sz]));
  S.solid(new THREE.CylinderGeometry(2.5, 2.5, 0.2, 18), mat4([sx, sy + 0.04, sz]));
  S.solid(new THREE.CylinderGeometry(2.1, 2.1, 0.3, 18), mat4([sx, sy + 0.11, sz]));
  const runes = [];
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * (0.62 + i * 0.44), px = sx + Math.sin(a) * 3.5, pz = sz + Math.cos(a) * 3.5, hh = rng.range(2.2, 3.4);
    const st = rock(200 + i, { detail: 3, sx: 0.62, sy: hh / 1.6, sz: 0.4, cuts: 10, rough: 0.2, flat: -hh / 1.6 + 0.2 });
    const m = mat4([px, H(px, pz) + hh / 1.6 - 0.35, pz], [rng.range(-0.08, 0.08), a + Math.PI, rng.range(-0.1, 0.1)]);
    S.both(M.rock, st, m);
    runes.push(xform(tintGlow(runeGlyph(30 + i, 0.5), 0x7fe6ff, 0), { p: [0, 0.3, 0.37] }).applyMatrix4(m));
  }
  // the rune marks light up with the shrine
  const runeMesh = new THREE.Mesh(merge(runes), new THREE.MeshStandardMaterial({ color: 0x1a2a2c, emissive: 0x7fe6ff, emissiveIntensity: 0.05, roughness: 0.6 }));
  S.group.add(runeMesh);
  const shrine = crystalSwitch(S, mat4([sx, sy + 0.4, sz]), {
    color: 0x7fe6ff, h: 1.05, size: 1.15, note: 0, radius: 9,
    onWake: (g) => {
      lanterns.forEach((l, i) => g.after(0.5 + i * 0.42, () => { l.lit(1); g.fx.rise(l.pos, 0xffc46a, 10, 0.3, 1.2, 0.1); g.sfx('lantern', l.pos, { n: i }); }));
      g.ui.toast('The old lanterns remember the light');
      g.flags.shrine = true;
    },
  });
  S.updaters.push((dt) => { runeMesh.material.emissiveIntensity += ((shrine.awake ? 3.2 : 0.05) - runeMesh.material.emissiveIntensity) * Math.min(1, dt * 1.5); });
  S.triggers.push({ test: (p) => p.x > 0.5 && !shrine.awake, fn: (g) => g.ui.hint('cast') });

  // ---------------- lantern path ----------------
  for (const [x, z, ry] of [[-3.5, 2.3, 0], [14.5, -3.4, 0.4], [26.5, -1.0, 2], [38.5, 1.6, 1], [45.6, -1.3, 0], [62.3, 2.4, 3], [94.6, 1.2, 1], [127.6, 1.4, 0.5], [133.5, -3.0, 2.2], [140.4, 2.6, 0.3]]) {
    lanterns.push(A.lanternPost(S, mat4([x, H(x, z) - 0.05, z], [0, ry, 0]), { h: 2.35, lit: 0, intensity: 7.5, dist: 10 }));
  }

  // ---------------- balance log to the old stump ----------------
  {
    const cx = 31.2, cz = 4.6, gy = H(cx, cz), top = gy + 2.7;
    const stump = tube([V(0, -0.8, 0), V(0, 1.2, 0), V(0.05, 2.7, 0)], (t) => 1.45 * (1 - 0.12 * t) * (1 + 0.55 * Math.exp(-t * 7)), { radial: 22, seg: 9, uRep: 5, vScale: 0.2, noise: 0.1, seed: 5, lobes: (t, a) => 1 + 0.22 * Math.exp(-t * 4) * Math.cos(5 * a + 1) + 0.05 * Math.cos(9 * a), capEnd: false });
    paint(stump, (p) => { const k = 0.6 + 0.4 * smooth(0, 2.4, p.y); return [k, k, k]; });
    S.both(M.bark, stump, mat4([cx, gy, cz]), SURF.wood);
    const cap = new THREE.CylinderGeometry(1.3, 1.3, 0.12, 22); const cu = cap.attributes.uv, cp = cap.attributes.position;
    for (let i = 0; i < cu.count; i++) cu.setXY(i, cp.getX(i) * 0.25 + 0.125, cp.getZ(i) * 0.9);
    S.both(M.wood, ensureColor(cap), mat4([cx + 0.05, top - 0.04, cz]), SURF.wood);
    const a = V(24.6, H(24.6, 2.4) + 0.2, 2.4), b = V(cx - 1.15, top - 0.42, cz - 0.3);
    const mid = a.clone().lerp(b, 0.5); mid.y += 0.15;
    const log = logGeo(77, 1, 0.44, { pts: [a.clone().add(V(-1.6, -0.45, -0.5)), a, mid, b, b.clone().add(V(1.0, 0.25, 0.1))] });
    S.both(M.bark, log, null, SURF.wood);
    S.narrow.push({ a: a.clone().setY(a.y + 0.44), b: b.clone().setY(b.y + 0.44), r: 0.62 });
    S.triggers.push({ test: (p) => p.distanceTo(a) < 2.4, fn: (g) => g.ui.hint('balance') });
    // mushrooms and moss on the stump
    const gm = ctx.glowMushM;
    for (let i = 0; i < 9; i++) { const an = rng.range(0, TAU), rr = rng.range(0.2, 1.1); gm[rng.int(0, 1)].push(mat4([cx + Math.cos(an) * rr, top + 0.01, cz + Math.sin(an) * rr], [0, 0, 0], rng.range(0.7, 1.5))); }
    for (let i = 0; i < 7; i++) { const an = rng.range(0.5, 2.6), px = cx + Math.cos(an) * 1.9, pz = cz + Math.sin(an) * 1.9; gm[2].push(mat4([px, H(px, pz), pz], [0, 0, 0], rng.range(0.8, 1.5))); }
    S.light(cx, top + 0.8, cz, 0x55ffe0, 3.2, 7);
    wisp(S, cx, top + 1.35, cz);
  }

  // ---------------- the gorge bridge ----------------
  const BZ = 0.5;
  A.plankBridge(S, V(45.2, 2.52, BZ), V(61.9, 2.56, BZ), { w: 2.2, drop: 0.5, seed: 3 });
  for (const [x, sgn] of [[45.3, -1], [61.8, 1]]) for (const z of [BZ - 1.25, BZ + 1.25]) {
    S.both(M.woodDark, tube([V(x, 1.4, z), V(x + sgn * 0.03, 3.2, z), V(x, 4.25, z)], (t) => 0.17 - 0.04 * t, { radial: 8, seg: 5 }), null, SURF.wood);
    S.add(M.rope, xform(new THREE.TorusGeometry(0.17, 0.035, 5, 12), { r: [Math.PI / 2, 0, 0] }), mat4([x, 3.6, z]));
  }
  S.checkpoints.push({ pos: V(44.5, H(44.5, 0.4) + 0.05, 0.4), r: 2 }, { pos: V(63.5, H(63.5, 0.3) + 0.05, 0.3), r: 2 });

  // ---------------- behind the waterfall ----------------
  wisp(S, 54.6, -0.75, -19.9, true);
  S.light(53.5, -0.6, -19.8, 0x66e8ff, 4.5, 8);
  for (let i = 0; i < 12; i++) { const x = rng.range(49.5, 56.5), z = rng.range(-20.6, -19.2); ctx.glowMushM[rng.int(0, 2)].push(mat4([x, H(x, z) - 0.02, z], [0, 0, 0], rng.range(0.8, 1.8))); }
  S.triggers.push({ test: (p) => p.z < -17.5 && p.x > 47 && p.x < 58 && p.y < 1, fn: (g) => g.ui.toast('A hollow behind the falls…') });

  // ---------------- the mossy ruins ----------------
  const RY = 2.7;
  const flat = (x, z) => H(x, z);
  // weathered paving
  for (let i = 0; i < 46; i++) {
    const x = rng.range(64.5, 91), z = rng.range(-3.6, 2.6);
    const s = box(rng.range(0.9, 1.7), 0.14, rng.range(0.7, 1.3), 0.05);
    const k = rng.range(0.75, 1.02); tint(s, new THREE.Color(k, k, k));
    S.add(M.stoneBlock, s, mat4([x, flat(x, z) + 0.01, z], [rng.range(-0.03, 0.03), rng.range(0, TAU), rng.range(-0.03, 0.03)]), { cast: false });
  }
  // entry arch across the path
  const west = mat4([65.6, flat(65.6, 0) - 0.1, 0.2], [0, Math.PI / 2, 0]);
  A.archWall(S, west, { w: 7.6, h: 6.2, t: 1.3, aw: 3.4, ah: 4.9 });
  A.wall(S, mat4([65.6, flat(65.6, -6) - 0.3, -6.3], [0, Math.PI / 2, 0]), { w: 5, h: 5.2, t: 1.2, ruin: 11 });
  A.wall(S, mat4([65.6, flat(65.6, 5) - 0.3, 5.1], [0, Math.PI / 2, 0]), { w: 2.2, h: 3.6, t: 1.2, ruin: 12 });
  // broken top of the arch
  for (let i = 0; i < 7; i++) { const z = -3.2 + i * 1.05; const hh = rng.range(0.3, 1.1); S.add(M.stoneBlock, box(1.25, hh, 0.98, 0.06), mat4([65.6, flat(65.6, 0) + 6.1 + hh / 2, z + 0.2], [0, rng.range(-0.05, 0.05), 0])); }
  // back wall with window arches, hung with ivy
  A.archWall(S, mat4([76.5, RY - 0.3, -7.1]), { w: 8, h: 5.6, t: 1.1, aw: 2.3, ah: 3.3, sill: 1.3, solid: false });
  A.wall(S, mat4([82.6, RY - 0.3, -7.1]), { w: 4.2, h: 6.4, t: 1.1, ruin: 21, solid: false });
  A.archWall(S, mat4([87.2, RY - 0.3, -7.1]), { w: 5, h: 5.0, t: 1.1, aw: 2.0, ah: 3.0, sill: 1.3, solid: false });
  A.wall(S, mat4([71.2, RY - 0.3, -7.6]), { w: 2.6, h: 3.4, t: 1.1, ruin: 23, solid: false });
  for (const [x, w, h, d] of [[75.2, 4, 5, 1.2], [79, 3, 4.6, 1.0], [83, 4, 5.6, 1.3], [88, 3.4, 4.4, 1.1]]) S.add(M.leaf, ivy(Math.round(x * 3), w, h, { density: d }), mat4([x, RY - 0.1, -6.5]), { cast: false });
  S.add(M.leaf, ivy(91, 3.2, 5.5, { density: 1.2 }), mat4([64.9, RY, 2.4], [0, -Math.PI / 2, 0]), { cast: false });
  // colonnade
  A.column(S, mat4([74.5, RY - 0.1, -4.4]), { h: 5.6, r: 0.44 });
  A.column(S, mat4([78.7, RY - 0.1, -4.4]), { h: 5.6, r: 0.44, broken: 0.52 });
  A.column(S, mat4([82.9, RY - 0.1, -4.4]), { h: 5.6, r: 0.44 });
  A.column(S, mat4([87.1, RY - 0.1, -4.4]), { h: 5.6, r: 0.44, broken: 0.28 });
  S.add(M.carved, box(1.4, 0.55, 1.2, 0.06), mat4([74.5, RY + 5.75, -4.4]));
  S.add(M.carved, box(1.4, 0.55, 1.2, 0.06), mat4([82.9, RY + 5.75, -4.4]));
  // fallen drum + rubble
  S.both(M.carved, xform(new THREE.CylinderGeometry(0.44, 0.44, 1.5, 16), { r: [0, 0, Math.PI / 2] }), mat4([80.3, RY + 0.36, -3.2], [0, 0.5, 0]));
  A.rubble(S, 5, 79.5, -4.6, 2.2, 9, H); A.rubble(S, 6, 87.5, -4.8, 1.8, 7, H); A.rubble(S, 7, 67.5, -5.5, 1.6, 6, H); A.rubble(S, 8, 69.5, 4.6, 1.6, 6, H);
  A.statue(S, mat4([85.2, RY - 0.1, -5.4], [0, 0.15, 0]), { h: 3.0, seed: 2 });
  // the vine tower
  const TX = 70.4, TZ = -6.0, TR = 2.3, TH = 7.2;
  A.tower(S, mat4([TX, RY - 0.4, TZ]), { r: TR, h: TH + 0.4, roof: 0, crenel: true, windows: 2, winAngle: 0.6, winStep: -1.3, seed: 4 });
  const topY = RY + TH;
  S.add(M.leaf, ivy(301, 2.3, TH + 0.2, { density: 2.2, leaf: 0.3 }), mat4([TX, RY, TZ + TR + 0.06]), { cast: false });
  for (const dx of [-0.55, 0.05, 0.6]) S.add(M.bark, tube([V(TX + dx, RY - 0.2, TZ + TR + 0.1), V(TX + dx + 0.2, RY + 2.4, TZ + TR + 0.14), V(TX + dx - 0.15, RY + 5, TZ + TR + 0.12), V(TX + dx + 0.05, topY + 0.3, TZ + TR - 0.1)], 0.07, { radial: 5, seg: 12, vScale: 0.6 }), null, { cast: false });
  S.climbs.push({ x: TX, z: TZ + TR + 0.02, nx: 0, nz: 1, w: 2.0, y0: RY, y1: topY });
  S.triggers.push({ test: (p) => Math.hypot(p.x - TX, p.z - (TZ + TR + 1.2)) < 2.2, fn: (g) => g.ui.hint('climb') });
  wisp(S, TX, topY + 1.4, TZ);
  { const pts = []; for (let i = 0; i <= 16; i++) { const an = 0.7 + (i / 16) * (TAU - 1.4); pts.push([TX + Math.sin(an) * (TR - 0.12), TZ + Math.cos(an) * (TR - 0.12)]); } S.soup.wall(pts, topY - 0.2, topY + 1.0); } // parapet keeps the hero on the tower top
  {
    const c = new Cards(), r2 = new RNG(8);
    for (let i = 0; i < 9; i++) { const a = r2.range(0, TAU); hangVine(c, r2, V(TX + Math.sin(a) * (TR + 0.1), topY + r2.range(-0.3, 0.2), TZ + Math.cos(a) * (TR + 0.1)), r2.range(1.2, 3.4), PAL.emerald); }
    S.add(M.leaf, c.build(), null, { cast: false });
  }

  // rune block puzzle: push the block onto the plate to hold the door open
  const doorX = 90.6, doorZ = -1.0;
  A.archWall(S, mat4([doorX, RY - 0.3, doorZ], [0, Math.PI / 2, 0]), { w: 14.6, h: 6.4, t: 1.4, aw: 2.9, ah: 4.4, crenel: true });
  S.add(M.leaf, ivy(57, 4.5, 5, { density: 1.3 }), mat4([doorX - 0.75, RY, 3.4], [0, -Math.PI / 2, 0]), { cast: false });
  const slab = ensureColor(box(0.7, 4.7, 3.0, 0.06));
  const glyph = merge([xform(tintGlow(runeGlyph(71, 1.1), 0x7fe6ff, 1), { r: [0, -Math.PI / 2, 0], p: [-0.36, 0.3, 0] }), xform(tintGlow(runeGlyph(72, 1.1), 0x7fe6ff, 1), { r: [0, Math.PI / 2, 0], p: [0.36, 0.3, 0] })]);
  const door = gate(S, { parts: [[M.carvedClean, slab], [M.runeGlow, glyph]], coll: new THREE.BoxGeometry(0.7, 4.7, 3.0), pos: V(doorX, RY + 2.25, doorZ), travel: V(0, -4.55, 0), speed: 0.5, closeSpeed: 1.5 });
  const block = pushBlock(S, { a: V(75.6, RY + 0.0, 1.5), b: V(83.2, RY + 0.0, 1.5), size: 1.35, seed: 4 });
  pressurePlate(S, mat4([83.2, RY + 0.02, 1.5]), {
    size: 1.7, blocks: [block],
    onDown: (g) => { door.open(1); if (!g.flags.door) { g.flags.door = true; g.ui.toast('The rune door answers'); } },
    onUp: () => door.open(0),
  });
  S.triggers.push({ test: (p) => p.x > 72.5 && p.x < 77 && Math.abs(p.z - 1.5) < 3, fn: (g) => g.ui.hint('push') });
  S.checkpoints.push({ pos: V(92.6, H(92.6, -1) + 0.05, -1), r: 1.6 });

  // ---------------- the canopy walk ----------------
  const deckOf = (tx, tz, y) => { const t = trees.find((q) => Math.abs(q.x - tx) < 0.1 && Math.abs(q.z - tz) < 0.1); const k = t.trunkAt(y - t.y); return { c: V(t.x + k.x, y, t.z + k.z), r: k.r }; };
  const D1 = deckOf(100, -3.2, 6.0), D2 = deckOf(110.5, 1.8, 6.6), D3 = deckOf(122, -2.2, 6.6);
  const ang = (c, p) => Math.atan2(p.x - c.x, p.z - c.z);
  const rim = (D, R, a) => V(D.c.x + Math.sin(a) * R, D.c.y, D.c.z + Math.cos(a) * R);
  const R1 = D1.r + 2.2, R2 = D2.r + 2.3, R3 = D3.r + 2.2;
  const rampA = V(93.2, H(93.2, -1.2) + 0.1, -1.2), a1in = ang(D1.c, rampA), p1in = rim(D1, R1 - 0.15, a1in);
  const a12 = ang(D1.c, D2.c), a21 = ang(D2.c, D1.c), a23 = ang(D2.c, D3.c), a32 = ang(D3.c, D2.c);
  const rampB = V(131.6, H(131.6, -1) + 0.1, -1.0), a3out = ang(D3.c, rampB), p3out = rim(D3, R3 - 0.15, a3out);
  treeDeck(S, D1.c, D1.r - 0.05, R1, [[a1in, 0.42], [a12, 0.42]], 1);
  treeDeck(S, D2.c, D2.r - 0.05, R2, [[a21, 0.42], [a23, 0.5]], 2);
  treeDeck(S, D3.c, D3.r - 0.05, R3, [[a32, 0.5], [a3out, 0.42]], 3);
  A.plankBridge(S, rampA, p1in, { w: 1.9, drop: 0.0, seed: 5 });
  A.plankBridge(S, rim(D1, R1 - 0.15, a12), rim(D2, R2 - 0.15, a21), { w: 1.7, drop: 0.55, seed: 6 });
  A.plankBridge(S, p3out, rampB, { w: 1.9, drop: 0.0, seed: 7 });
  // support posts under the ramps
  for (const [p, q] of [[rampA, p1in], [p3out, rampB]]) for (const t of [0.35, 0.7]) { const m = p.clone().lerp(q, t); for (const dz of [-0.8, 0.8]) S.add(M.woodDark, tube([V(m.x, m.y - 0.1, m.z + dz), V(m.x + 0.1, m.y - 3, m.z + dz * 1.3), V(m.x, Math.max(H(m.x, m.z + dz * 1.4) - 0.5, m.y - 9), m.z + dz * 1.4)], 0.1, { radial: 6, seg: 5 }), null); }
  // hanging lanterns in the canopy
  for (const [D, da] of [[D1, 2.3], [D2, -2.2], [D3, 2.6]]) { const p = rim(D, D.r + 1.3, da); lanterns.push(A.lanternPost(S, mat4([p.x, p.y + 0.3, p.z]), { h: 2.6, hang: true, chain: 2.6, lit: 0, intensity: 8, dist: 11, color: 0xffd07a })); }
  // the drifting platform between the second and third deck, woken by a canopy crystal
  const pa = rim(D2, R2 + 1.25, a23), pb = rim(D3, R3 + 1.25, a32);
  const discG = merge([xform(ensureColor(new THREE.CylinderGeometry(1.25, 1.1, 0.16, 16)), { p: [0, -0.08, 0] })]);
  const cu2 = discG.attributes.uv, cp2 = discG.attributes.position; for (let i = 0; i < cu2.count; i++) cu2.setXY(i, cp2.getX(i) * 0.2, cp2.getZ(i) * 0.6);
  const under = merge([lathe([[1.1, -0.16], [0.8, -0.34], [0.3, -0.5], [0.0, -0.56]], 12), xform(new THREE.TorusGeometry(1.2, 0.07, 6, 20), { r: [Math.PI / 2, 0, 0], p: [0, -0.06, 0] })].map(ni));
  const cry = merge([0, 1, 2].map((i) => xform(new THREE.OctahedronGeometry(0.2, 0), { s: [0.7, 1.8, 0.7], p: [Math.cos(i * 2.1) * 0.5, -0.75 - (i % 2) * 0.12, Math.sin(i * 2.1) * 0.5], r: [0.2 * i, 0, 0.3 - 0.3 * i] })).map(ni));
  tintGlow(cry, 0x7fe6ff, 1);
  const plat = platform(S, { parts: [[M.wood, discG], [M.bronze, under], [M.crystal, cry]], coll: new THREE.CylinderGeometry(1.25, 1.25, 0.2, 12).translate(0, -0.1, 0), a: pa, b: pb, speed: 1.9, wait: 1.6, bob: 0.05, surf: SURF.wood,
    onUpdate: (api, dt, t, c) => { if (api.active && Math.random() < dt * 8) c.fx.trail(V(api.object.position.x + (Math.random() - 0.5), api.object.position.y - 0.8, api.object.position.z + (Math.random() - 0.5)), 0x7fe6ff, 0.1); } });
  const cs = rim(D2, D2.r + 1.25, a23 + 1.25);
  crystalSwitch(S, mat4([cs.x, cs.y, cs.z]), { color: 0x7fe6ff, h: 0.8, size: 0.85, note: 2, radius: 9, onWake: (g) => { plat.active = true; g.ui.toast('The drifting platform stirs'); } });
  S.triggers.push({ test: (p) => p.distanceTo(D2.c) < R2 + 0.5 && !plat.active, fn: (g) => g.ui.hint('cast') });
  ctx.debug = { D1, D2, D3, R1, R2, R3, a1in, a12, a21, a23, a32, a3out, pa, pb, cs, rampA, rampB, plat };
  S.checkpoints.push({ pos: rim(D1, D1.r + 1.2, a1in), r: 1.6 }, { pos: rim(D2, D2.r + 1.2, a21), r: 1.6 }, { pos: rim(D3, D3.r + 1.2, a3out), r: 1.6 }, { pos: V(133, H(133, -1) + 0.05, -1), r: 2 });

  // ---------------- castle approach & drawbridge ----------------
  A.statue(S, mat4([129.2, H(129.2, -4.6) - 0.1, -4.6], [0, 0.5, 0]), { h: 3.2, seed: 3 });
  A.statue(S, mat4([137.2, H(137.2, 4.4) - 0.1, 4.4], [0, 2.6, 0]), { h: 3.2, seed: 4 });
  A.wall(S, mat4([135.5, H(135.5, -6.2) - 0.3, -6.4]), { w: 9, h: 3.2, t: 0.9, ruin: 31, solid: false });
  S.add(M.leaf, ivy(131, 7, 3, { density: 1.4 }), mat4([135.5, H(135.5, -6) - 0.1, -5.9]), { cast: false });
  A.rubble(S, 9, 131, 3.8, 1.8, 6, H);
  // gate posts on the forest bank
  for (const z of [-2.2, 2.2]) { A.column(S, mat4([141.0, CASTLE_Y - 0.15, z]), { h: 3.4, r: 0.36 }); lanterns.push(A.lanternPost(S, mat4([141.0, CASTLE_Y + 3.2, z]), { h: 0.55, hang: true, chain: 0.01, lit: 0, intensity: 6, dist: 9 })); }
  const bridge = drawbridge(S, { pivot: V(153.75, CASTLE_Y + 0.02, 0), length: 12.2, width: 3.6, anchors: [V(155.2, CASTLE_Y + 7.4, -1.7), V(155.2, CASTLE_Y + 7.4, 1.7)], onDown: (g) => { g.ui.toast('The way to the castle is open'); } });
  ctx.drawbridge = bridge;
  lever(S, mat4([138.6, CASTLE_Y - 0.02, -2.7], [0, 0.2, 0]), { prompt: 'Release the drawbridge', onPull: (g) => { bridge.lower(); g.cinematic('drawbridge'); } });
  S.triggers.push({ test: (p) => p.x > 134 && p.x < 141, fn: (g) => g.ui.hint('interact') });

  // ---------------- instantiate glow mushrooms (incl. the clusters added above) ----------------
  ctx.glowMushVar.forEach((g, k) => S.inst(M.glowMushroom, g, ctx.glowMushM[k], { cast: false }));

  // ---------------- camera direction ----------------
  S.camKeys.push(
    { x: -14, dist: 10.5, pitch: 0.17, yaw: 0.22, fov: 38, lift: 1.35, z0: 0, zf: 0.6 },
    { x: 4, dist: 12.5, pitch: 0.2, yaw: 0.0, fov: 40, lift: 1.4, z0: -1, zf: 0.6 },
    { x: 22, dist: 11.5, pitch: 0.19, yaw: -0.1, fov: 40, lift: 1.4, z0: -1, zf: 0.6 },
    { x: 40, dist: 12.5, pitch: 0.2, yaw: -0.16, fov: 40, lift: 1.5, z0: 0, zf: 0.55 },
    { x: 54, dist: 18, pitch: 0.21, yaw: 0.0, fov: 42, lift: 1.3, z0: -1.5, zf: 0.5 },
    { x: 66, dist: 13, pitch: 0.2, yaw: 0.14, fov: 40, lift: 1.5, z0: 0, zf: 0.55 },
    { x: 80, dist: 13.5, pitch: 0.21, yaw: 0.0, fov: 40, lift: 1.6, z0: -0.5, zf: 0.55 },
    { x: 93, dist: 13.5, pitch: 0.17, yaw: -0.18, fov: 40, lift: 1.5, z0: -1, zf: 0.5 },
    { x: 110, dist: 17.5, pitch: 0.13, yaw: 0.0, fov: 43, lift: 1.9, z0: -0.5, zf: 0.45 },
    { x: 126, dist: 14, pitch: 0.17, yaw: -0.12, fov: 40, lift: 1.6, z0: -1, zf: 0.5 },
    { x: 138, dist: 15, pitch: 0.16, yaw: -0.3, fov: 41, lift: 1.9, z0: 0, zf: 0.5 },
    { x: 150, dist: 16, pitch: 0.15, yaw: -0.2, fov: 42, lift: 2.2, z0: 0, zf: 0.5 },
  );
  // down by the water and behind the falls: closer, lower, turned toward the cascade
  S.camZones.push({ test: (p) => p.x > 45 && p.x < 62 && p.y < 0.6 && p.z > -15, dist: 12.5, pitch: 0.12, lift: 1.6, zf: 0.75, blend: 1.4 });
  S.camZones.push({ test: (p) => p.x > 45 && p.x < 60 && p.y < 1.5 && p.z <= -15, dist: 8.5, pitch: 0.1, yaw: (p) => (p.x < 50 ? -0.7 : 0.25), lift: 1.2, zf: 1.0, fov: 46, blend: 1.3 });
  // on top of the vine tower: pull back to take in the ruins
  S.camZones.push({ test: (p) => p.y > topY - 1.2 && Math.hypot(p.x - TX, p.z - TZ) < 3.2, dist: 17, pitch: 0.3, lift: 0.6, zf: 0.8, blend: 1.2 });
  S.sounds.push({ pos: V(100, 6, 0), type: 'wind', radius: 40 });
}
