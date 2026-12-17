// Environment B — The Forgotten Fairy-Tale Castle: gatehouse, overgrown courtyard,
// the great hall with its stained glass and sun-crystal lift, and the ruined stair
// tower that winds down the cliff into the caverns.
import * as THREE from 'three';
import { RNG, lerp, TAU, mat4, merge, xform, paint, tint, setAttr, ensureColor, smooth, uvBox, fbm2 } from '../core/util.js';
import { M, G } from '../gfx/materials.js';
import { rock, tube, box, lathe, plank } from '../gen/geo.js';
import { ivy, smallTree, grassTuft, flower, PAL, bush } from '../gen/flora.js';
import * as A from '../gen/arch.js';
import { SURF } from '../systems/physics.js';
import { Shafts } from '../gfx/shafts.js';
import { makeField } from '../gfx/particles.js';
import { makeWater } from '../gfx/water.js';
import { wisp, crystalSwitch, platform, runeGlyph, tintGlow } from '../systems/interact.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ni = (g) => (g.index ? g.toNonIndexed() : g);
export const CY = 3.0;                 // plateau height
export const HALL = { x0: 192, x1: 224.6, zb: -9.4, zf: 6.2, h: 13.5 };
export const TOWER = { x: 230.6, z: -6.4, r: 5.4, top: 7.5, bottom: -14 };

function flip(g) { g = ni(g); const p = g.attributes.position.array, n = g.attributes.normal.array, u = g.attributes.uv.array; for (let i = 0; i < p.length; i += 9) { for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; const q = n[i + 3 + k]; n[i + 3 + k] = n[i + 6 + k]; n[i + 6 + k] = q; } const j = (i / 9) * 6; for (let k = 0; k < 2; k++) { const t = u[j + 2 + k]; u[j + 2 + k] = u[j + 4 + k]; u[j + 4 + k] = t; } } for (let i = 0; i < n.length; i++) n[i] = -n[i]; return g; }

export function buildCastle(S, ctx) {
  const rng = new RNG(909);
  const dens = ctx.density;

  // ---------------- plateau ----------------
  A.floor(S, mat4([190.8, CY + 0.04, -1.5]), 67.6, 23, { t: 1.2, shadeFn: (p) => { const k = 0.78 + 0.22 * fbm2(p.x * 0.2, p.z * 0.2, 2); return [k, k, k]; } });
  S.soup.wall([[156, 8.2], [226, 8.2]], -5, 40);
  S.soup.wall([[156, -11.4], [192, -11.4]], -5, 40);
  // cliff the castle stands on (visible beyond the moat and around the stair tower)
  const cl = [rock(51, { detail: 3, sx: 1.2, sy: 1.5, sz: 1.0, cuts: 13, strata: 4 }), rock(52, { detail: 3, sx: 1.0, sy: 1.3, sz: 1.1, cuts: 12, strata: 6 })];
  for (let i = 0; i < 26; i++) { const x = 154 + rng.range(0, 72), front = i % 2, sc = rng.range(3.5, 6); S.add(M.cliff, cl[i % 2], mat4([x, CY - sc * 1.6 - rng.range(0.6, 3), front ? rng.range(10.5, 13) : rng.range(-16, -13)], [rng.range(-0.2, 0.2), rng.range(0, TAU), rng.range(-0.2, 0.2)], sc)); }
  for (let i = 0; i < 14; i++) S.add(M.cliff, cl[i % 2], mat4([153.4 + rng.range(-0.5, 1.2), CY - rng.range(2.5, 12), rng.range(-13, 12)], [rng.range(-0.2, 0.2), rng.range(0, TAU), rng.range(-0.2, 0.2)], rng.range(2.6, 4.6)));
  // far silhouettes for depth: distant spires and crags
  for (const [x, z, r, h, roof] of [[176, -30, 4, 30, 9], [207, -27, 6.5, 40, 14], [236, -36, 4.5, 34, 10], [192, -44, 3.6, 46, 9], [224, -50, 3.2, 50, 8]]) A.tower(S, mat4([x, CY - 8, z]), { r, h, roof, solid: false, windows: 4, winGlow: 1.5, winAngle: -0.5, winStep: 0.5, seed: Math.round(x) });
  for (let i = 0; i < 12; i++) S.add(M.cliff, cl[i % 2], mat4([150 + i * 9 + rng.range(-4, 4), CY - 14 + rng.range(-4, 8), rng.range(-70, -38)], [0, rng.range(0, TAU), 0], rng.range(12, 22)), { cast: false });
  A.wall(S, mat4([207, CY - 3, -21]), { w: 62, h: 15, t: 2, crenel: true, solid: false });

  // ---------------- gatehouse ----------------
  const gate = mat4([156.6, CY - 0.3, 0], [0, Math.PI / 2, 0]);
  A.archWall(S, gate, { w: 8, h: 9.5, t: 2.6, aw: 3.9, ah: 5.6, crenel: true });
  A.tower(S, mat4([157.2, CY - 0.6, -6.2]), { r: 2.7, h: 13.5, roof: 6.5, windows: 3, winAngle: 0.3, winGlow: 1.2, seed: 1 });
  A.tower(S, mat4([157.2, CY - 0.6, 6.2]), { r: 2.7, h: 2.6, roof: 0, windows: 0, seed: 2 }); // the fore tower fell long ago: only a mossy stump remains
  A.rubble(S, 43, 160.4, 6.6, 1.6, 8, () => CY, 0.7);
  S.add(M.iron, A.portcullis(3.9, 3.2), mat4([156.0, CY + 3.4, 0], [0, Math.PI / 2, 0]));
  A.banner(S, mat4([155.2, CY + 9.0, -2.9], [0, -Math.PI / 2, 0]), { w: 1.3, h: 4.6, emblem: 'sun' });
  A.banner(S, mat4([155.2, CY + 9.0, 2.9], [0, -Math.PI / 2, 0]), { w: 1.3, h: 4.6, emblem: 'moon', color: [0.07, 0.2, 0.42] });
  // drawbridge winding beams
  for (const z of [-1.7, 1.7]) S.add(M.woodDark, xform(box(1.6, 0.3, 0.3, 0.04), {}), mat4([155.6, CY + 7.4, z]));

  // ---------------- curtain walls ----------------
  A.wall(S, mat4([174.5, CY - 0.4, -12]), { w: 33, h: 8.5, t: 1.6, crenel: true });
  A.tower(S, mat4([175, CY - 0.6, -13.2]), { r: 2.4, h: 15, roof: 6, windows: 3, winAngle: -0.4, winStep: 0.45, winGlow: 1.4, seed: 3 });
  A.tower(S, mat4([190.6, CY - 0.6, -12.6]), { r: 2.9, h: 19, roof: 8, windows: 4, winAngle: -0.5, winStep: 0.4, winGlow: 1.4, seed: 4 });
  // front parapet (low, so the courtyard stays visible)
  A.wall(S, mat4([191.5, CY - 0.4, 8.9]), { w: 66, h: 1.5, t: 0.8, crenel: true, crenelSide: 1, solid: false });
  for (const [x, w, h, d] of [[164, 5, 6, 1.1], [170.5, 4, 7.5, 1.4], [180, 6, 6.5, 1.2], [186.5, 4, 5, 1.0]]) S.add(M.leaf, ivy(Math.round(x * 5), w, h, { density: d }), mat4([x, CY, -11.15]), { cast: false });
  A.banner(S, mat4([167.4, CY + 7.6, -11.1]), { w: 1.5, h: 5, emblem: 'tree', color: [0.1, 0.32, 0.2] });
  A.banner(S, mat4([183.4, CY + 7.6, -11.1]), { w: 1.5, h: 5, emblem: 'sun' });

  // ---------------- courtyard garden ----------------
  // fountain
  const FX = 173.5, FZ = -1.6;
  S.add(M.carved, merge([lathe([[2.5, 0], [2.6, 0.16], [2.45, 0.5], [2.55, 0.62], [2.25, 0.66], [2.2, 0.3], [0.5, 0.26]], 28, { uRep: 5 }), lathe([[0.42, 0.26], [0.34, 0.9], [0.5, 1.5], [1.15, 1.72], [1.22, 1.84], [1.0, 1.86], [0.4, 1.74]], 18)].map(ni)), mat4([FX, CY, FZ]));
  S.solid(new THREE.CylinderGeometry(2.5, 2.5, 0.64, 16), mat4([FX, CY + 0.32, FZ]));
  S.solid(new THREE.CylinderGeometry(1.2, 0.5, 1.2, 10), mat4([FX, CY + 1.25, FZ]));
  S.group.add(makeWater({ x0: FX - 2.3, x1: FX + 2.3, z0: FZ - 2.3, z1: FZ + 2.3, y: CY + 0.5, step: 0.38, depthFn: (x, z) => (Math.hypot(x - FX, z - FZ) < 2.2 ? 0.25 + 0.1 * Math.hypot(x - FX, z - FZ) : -1), flowFn: (x, z) => [(x - FX) * 0.1, (z - FZ) * 0.1], shallow: 0x3aa894, deep: 0x0e4a58, clarity: 2.4, foam: 0.6 }));
  const st = A.statue(S, mat4([FX, CY + 1.78, FZ], [0, 0.3, 0], 0.62), { h: 3.0, plinth: 0.35, seed: 6 });
  S.sounds.push({ pos: V(FX, CY + 1, FZ), type: 'fountain', radius: 16 });
  S.updaters.push((dt, t, c) => { if (Math.random() < dt * 22 && Math.abs(c.focus.x - FX) < 30) { const a = Math.random() * TAU; c.fx.sparks.emit({ pos: { x: FX + Math.cos(a) * 1.05, y: CY + 1.8, z: FZ + Math.sin(a) * 1.05 }, vel: { x: Math.cos(a) * 0.9, y: 0.6, z: Math.sin(a) * 0.9 }, color: { r: 0.55, g: 0.75, b: 0.9 }, size: 0.07, life: 0.55, gravity: 9, drag: 0.2 }); } });
  // trees, shrubs, grass tufts and flowers pushing through the paving
  const trees = [[163.5, -7.6, PAL.blossom, 1.25], [181.5, -8.2, PAL.gold, 1.4], [171.6, -9.0, PAL.spring, 1.05]];
  trees.forEach(([x, z, pal, s], i) => { const t = smallTree(900 + i, { pal, h: 6.5, puffR: 1.9 }); const m = mat4([x, CY - 0.1, z], [0, i * 1.7, 0], s); S.add(M.bark, t.bark, m); S.add(M.leaf, t.leaves, m); S.add(M.canopyCore, t.core, m); S.solid(new THREE.CylinderGeometry(0.3, 0.4, 3, 6), mat4([x, CY + 1.5, z]), SURF.wood); S.add(M.stoneBlock, lathe([[1.0, 0], [1.05, 0.25], [0.9, 0.3], [0.85, 0.1]], 12, { uRep: 4 }), mat4([x, CY, z], [0, 0, 0], s)); });
  const tufts = [grassTuft(11, { blades: 6, h: 0.32, w: 0.034 }), grassTuft(12, { blades: 5, h: 0.5, w: 0.03 })], tm = [[], []];
  const fl = [flower('daisy', 71, {}), flower('bell', 72, {}), flower('cup', 73, { color: new THREE.Color(1.0, 0.62, 0.08) })], fm = [[], [], []];
  const bushes = [bush(60, 1, PAL.emerald), bush(61, 1, PAL.blossom)], bm = [[], []];
  for (let i = 0; i < 2200 * dens; i++) {
    const x = rng.range(159, 191), z = rng.range(-11, 8);
    const patch = fbm2(x * 0.22 + 4, z * 0.22, 3);
    if (patch < 0.08 || (Math.abs(z + 0.3) < 1.6 + patch * 2 && x < 190) || Math.hypot(x - FX, z - FZ) < 2.8) continue;
    tm[i % 2].push(mat4([x, CY - 0.03, z], [0, rng.range(0, TAU), 0], rng.range(0.8, 1.5)));
    if (rng.chance(0.045)) fm[rng.int(0, 2)].push(mat4([x, CY, z], [0, rng.range(0, TAU), 0], rng.range(0.9, 1.5)));
    if (rng.chance(0.006) && Math.abs(z + 0.3) > 4) bm[rng.int(0, 1)].push(mat4([x, CY - 0.1, z], [0, rng.range(0, TAU), 0], rng.range(0.6, 1.2)));
  }
  tufts.forEach((g, k) => S.inst(M.grass, g, tm[k], { cast: false })); fl.forEach((g, k) => S.inst(M.flower, g, fm[k], { cast: false }));
  bushes.forEach((b, k) => { S.inst(M.plant, b.leaves, bm[k], { cast: true }); S.inst(M.canopyCore, b.core, bm[k], { cast: true }); });
  for (const [x, z] of [[161.2, 2.6], [168.2, -5.2], [179, 2.8], [186.2, -5.4]]) A.lanternPost(S, mat4([x, CY, z]), { h: 2.5, lit: 1, iron: true, intensity: 6, dist: 9 });
  A.rubble(S, 41, 169, 3.5, 2.2, 7, () => CY); A.rubble(S, 42, 184, -8.5, 1.8, 6, () => CY);
  // stone benches
  for (const [x, z, ry] of [[168.6, -9.6, 0], [178.4, -9.6, 0]]) { S.both(M.stoneBlock, merge([xform(box(2.2, 0.16, 0.7, 0.04), { p: [0, 0.5, 0] }), xform(box(0.3, 0.46, 0.6, 0.04), { p: [-0.8, 0.23, 0] }), xform(box(0.3, 0.46, 0.6, 0.04), { p: [0.8, 0.23, 0] })].map(ni)), mat4([x, CY, z], [0, ry, 0])); }
  // wall-walk: stairs up to a ledge on the curtain wall
  A.stairs(S, mat4([180.2, CY, -10.2]), { w: 1.7, n: 13, rise: 0.25, run: 0.42, seed: 3 });
  A.floor(S, mat4([188.0, CY + 3.25, -10.2]), 4.8, 1.9, { t: 0.4, mat: M.flagstone });
  S.add(M.stoneBlock, merge([0, 1, 2].map((i) => xform(box(0.5, 3.0, 1.7, 0.05), { p: [186.2 + i * 1.8, CY + 1.4, -10.2] })).map(ni)), null);
  wisp(S, 188.6, CY + 4.6, -10.2);

  // ---------------- the great hall ----------------
  const H = HALL, hw = H.x1 - H.x0, hc = (H.x0 + H.x1) / 2;
  A.floor(S, mat4([hc, CY + 0.02, (H.zb + H.zf) / 2]), hw, H.zf - H.zb, { t: 0.3, mat: M.flagstoneIn, solid: false });
  // carpet runner
  { const g = uvBox(new THREE.BoxGeometry(hw - 4, 0.04, 2.6, 16, 1, 2), 1.5); ensureColor(g); paint(g, (p) => { const e = Math.abs(p.z) > 1.05; return e ? [0.75, 0.55, 0.16] : [0.42, 0.045, 0.06]; }); S.add(M.carpet, g, mat4([hc, CY + 0.06, -1.2]), { cast: false }); }
  // west facade with the great door
  const facade = mat4([H.x0, CY - 0.3, (H.zb + H.zf) / 2], [0, Math.PI / 2, 0]);
  A.archWall(S, facade, { w: H.zf - H.zb + 1.5, h: H.h + 2, t: 1.4, aw: 3.6, ah: 5.6, ax: (H.zb + H.zf) / 2 + 1.2, mat: M.bricks });
  { const d = A.doorLeaf(1.8, 5.2, { ring: true }); for (const [sg, ry] of [[1, 1.9], [-1, -1.9]]) { const m = mat4([H.x0 - 0.2, CY, -1.2 + sg * 1.8], [0, Math.PI / 2 + ry + (sg > 0 ? 0 : Math.PI), 0]); S.add(M.wood, d.wood.clone(), m); S.add(M.iron, d.iron.clone(), m); } }
  // back wall: four bays with stained glass
  const sh = new Shafts(), ld = new THREE.Vector3(0.2, -0.62, 0.76).normalize();
  const hues = [[205, 45, 350, 150, 280], [150, 50, 200, 30, 320], [280, 45, 205, 330, 170], [20, 48, 350, 200, 60]];
  const pool = [];
  for (let i = 0; i < 4; i++) {
    const x = H.x0 + 4.1 + i * 8.15;
    A.archWall(S, mat4([x, CY - 0.3, H.zb]), { w: 8.15, h: H.h + 0.6, t: 1.3, aw: 2.5, ah: 6.4, sill: 3.3, mat: M.bricksIn, trim: M.carvedClean });
    A.gothicWindow(S, mat4([x, CY + 3.0, H.zb]), { w: 2.5, h: 6.4, seed: 10 + i, hues: hues[i] });
    const col = new THREE.Color().setHSL(hues[i][0] / 360, 0.6, 0.6), col2 = new THREE.Color().setHSL(hues[i][1] / 360, 0.85, 0.62);
    const from = V(x, CY + 7.4, H.zb + 0.6);
    sh.add(from, ld, 11.5, 1.0, 2.0, col2, 0.34); sh.add(from.clone().add(V(0.5, 1.2, 0)), ld, 12, 0.6, 1.3, col, 0.26); sh.add(from.clone().add(V(-0.6, -1.4, 0)), ld, 10, 0.5, 1.2, col, 0.22);
    // coloured light pool where the beam meets the floor
    const hit = from.clone().addScaledVector(ld, (from.y - CY) / 0.62);
    const pg = new THREE.PlaneGeometry(4.4, 8.4, 1, 1); pg.rotateX(-Math.PI / 2); ensureColor(pg); paint(pg, () => [col2.r, col2.g, col2.b]); pool.push(xform(pg, { p: [hit.x, CY + 0.08, hit.z - 0.6] }));
    S.light(hit.x, CY + 1.2, hit.z - 0.5, col2, 5.5, 9);
    if (i < 3) { // pilaster column + banner between bays
      A.column(S, mat4([x + 4.07, CY, H.zb + 1.0]), { h: H.h - 1.6, r: 0.5, mat: M.carvedClean });
      A.banner(S, mat4([x + 4.07, CY + 9.6, H.zb + 1.75]), { w: 1.3, h: 4.4, emblem: ['sun', 'tree', 'moon'][i], color: [[0.5, 0.06, 0.08], [0.08, 0.3, 0.2], [0.08, 0.16, 0.42]][i] });
    }
  }
  { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c2 = cv.getContext('2d'), gr = c2.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c2.fillStyle = gr; c2.fillRect(0, 0, 128, 128);
    const pm = new THREE.Mesh(merge(pool), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), vertexColors: true, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false })); pm.renderOrder = 5; S.group.add(pm); }
  const shMesh = sh.build(1); S.group.add(shMesh); S.shafts = shMesh;
  // front arcade: tall open arches the camera looks through (dissolve near the hero)
  for (let i = 0; i < 4; i++) { const x = H.x0 + 4.1 + i * 8.15; A.archWall(S, mat4([x, CY + 6.2, H.zf]), { w: 8.15, h: H.h - 5.7, t: 1.1, aw: 6.9, ah: 5.9, solid: false, mat: M.bricks, voussoirs: true }); A.column(S, mat4([x - 4.07, CY, H.zf]), { h: 6.3, r: 0.46, mat: M.carvedClean, solid: i > 0 }); }
  A.column(S, mat4([H.x1 - 0.5, CY, H.zf]), { h: 6.3, r: 0.46, mat: M.carvedClean });
  // east wall with the gallery door
  const GY = TOWER.top; // gallery height
  A.archWall(S, mat4([H.x1, CY - 0.3, (H.zb + H.zf) / 2], [0, Math.PI / 2, 0]), { w: H.zf - H.zb + 1.5, h: H.h + 2, t: 1.2, aw: 2.3, ah: 3.7, sill: GY - CY + 0.3, ax: (H.zb + H.zf) / 2 - TOWER.z, mat: M.bricksIn, trim: M.carvedClean });
  // roof: slanted shingles + heavy timber trusses
  { const g = uvBox(new THREE.BoxGeometry(hw + 3, 0.5, 19, 8, 1, 4), 1 / 2.5); ensureColor(g); S.add(M.shingles, g, mat4([hc, CY + H.h + 2.9, (H.zb + H.zf) / 2 - 0.5], [0.24, 0, 0])); }
  for (let i = 0; i <= 8; i++) { const x = H.x0 + 0.8 + i * (hw - 1.6) / 8; S.add(M.woodDark, merge([xform(box(0.34, 0.4, 16.5, 0.04), { p: [0, 0, 0], r: [0.24, 0, 0] }), xform(box(0.3, 0.34, 15.6, 0.04), { p: [0, -1.9, 0.3] }), xform(box(0.26, 2.0, 0.26, 0.04), { p: [0, -0.9, -3] }), xform(box(0.26, 1.6, 0.26, 0.04), { p: [0, -1.1, 3.4] })].map(ni)), mat4([x, CY + H.h + 2.3, (H.zb + H.zf) / 2 - 0.5]), { cast: false }); }
  S.soup.wall([[H.x0 + 0.8, H.zf + 0.4], [H.x1, H.zf + 0.4]], -5, 30);
  // furnishings
  A.chandelier(S, mat4([H.x0 + 9.5, CY + 8.8, -1.2]), { r: 1.25, chain: 6.5 });
  A.chandelier(S, mat4([H.x0 + 23.2, CY + 9.4, -1.2]), { r: 1.25, chain: 6 });
  for (const [x, z, ry, sd] of [[H.x0 + 2.4, -7.6, 0.5, 11], [H.x0 + 2.4, 4.4, 2.4, 12]]) A.statue(S, mat4([x, CY, z], [0, ry, 0]), { h: 3.4, seed: sd, mat: M.carvedClean });
  // the brass orrery: a dreaming instrument that wakes with the hall's sun crystal
  const OX = H.x0 + 16.4, OZ = 2.6;
  S.both(M.carvedClean, lathe([[1.3, 0], [1.35, 0.2], [1.1, 0.3], [0.5, 0.42], [0.3, 1.2], [0.42, 1.3]], 14), mat4([OX, CY, OZ]));
  const rings = [];
  for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(merge([new THREE.TorusGeometry(1.0 + i * 0.32, 0.035, 6, 40), xform(new THREE.SphereGeometry(0.1 + i * 0.03, 10, 8), { p: [1.0 + i * 0.32, 0, 0] })].map(ni)), M.gold); ensureColor(m.geometry); m.position.set(OX, CY + 2.6, OZ); m.castShadow = true; S.group.add(m); rings.push(m); }
  const sunMat = new THREE.MeshStandardMaterial({ color: 0x221408, emissive: 0xffb44a, emissiveIntensity: 0.2, roughness: 0.3 });
  const sun = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), sunMat); sun.position.set(OX, CY + 2.6, OZ); S.group.add(sun);
  const oLight = S.light(OX, CY + 2.6, OZ, 0xffb44a, 8, 10); oLight.on = 0;
  let spin = 0.08;
  // gallery along the back wall, reached by the lift
  const gx0 = H.x0 + 13.2, gx1 = H.x1 - 0.5, gz0 = H.zb + 0.6, gz1 = H.zb + 5.4;
  A.floor(S, mat4([(gx0 + gx1) / 2, GY, (gz0 + gz1) / 2]), gx1 - gx0, gz1 - gz0, { t: 0.45, mat: M.flagstoneIn });
  for (let x = gx0 + 0.4; x < gx1; x += 3.9) { S.add(M.carvedClean, merge([xform(box(0.5, 0.5, gz1 - gz0, 0.05), { p: [0, -0.7, 0] }), xform(box(0.45, 1.8, 0.5, 0.05), { p: [0, -1.5, -(gz1 - gz0) / 2 + 0.5], r: [0.5, 0, 0] })].map(ni)), mat4([x, GY, (gz0 + gz1) / 2])); }
  A.ironRail(S, mat4([gx0 + 0.1, GY, gz1 - 0.1]), gx1 - gx0 - 0.2, 1.05);
  wisp(S, gx0 + 9.5, GY + 1.5, gz0 + 2.2);
  const LX = gx0 - 1.75, LZ = (gz0 + gz1) / 2;
  const slab = merge([xform(box(3.1, 0.3, 4.4, 0.05), { p: [0, -0.15, 0] })].map(ni));
  const lglyph = xform(tintGlow(runeGlyph(21, 1.2), 0xffc060, 1), { r: [-Math.PI / 2, 0, 0], p: [0, 0.012, 0] });
  const lrim = merge([xform(box(3.2, 0.12, 0.12, 0.02), { p: [0, -0.3, 2.2] }), xform(box(3.2, 0.12, 0.12, 0.02), { p: [0, -0.3, -2.2] }), xform(box(0.12, 0.12, 4.5, 0.02), { p: [1.55, -0.3, 0] }), xform(box(0.12, 0.12, 4.5, 0.02), { p: [-1.55, -0.3, 0] })].map(ni));
  const lift = platform(S, { parts: [[M.carvedClean, slab], [M.runeGlow, lglyph], [M.gold, lrim]], coll: new THREE.BoxGeometry(3.1, 0.3, 4.4).translate(0, -0.15, 0), a: V(LX, CY + 0.32, LZ), b: V(LX, GY, LZ), speed: 1.5, wait: 2.4, surf: SURF.stone,
    onUpdate: (api, dt, t, c) => { if (api.moving && Math.random() < dt * 14) c.fx.trail(V(LX + (Math.random() - 0.5) * 3, api.object.position.y - 0.3, LZ + (Math.random() - 0.5) * 4), 0xffc060, 0.1); if (api.moving) c.game.sfx('lift', api.object.position, { loop: true }); } });
  for (const z of [LZ - 2.35, LZ + 2.35]) S.add(M.gold, merge([xform(new THREE.CylinderGeometry(0.05, 0.05, GY - CY + 2.4, 6), { p: [LX - 1.7, (GY - CY + 2.4) / 2, 0] }), xform(new THREE.CylinderGeometry(0.05, 0.05, GY - CY + 2.4, 6), { p: [LX + 1.7, (GY - CY + 2.4) / 2, 0] })].map(ni)), mat4([0, CY, z]), { cast: false });
  const sunCrystal = crystalSwitch(S, mat4([LX - 3.4, CY, LZ + 2.2]), { color: 0xffc060, h: 1.0, size: 1.05, note: 4, radius: 9, onWake: (g) => { lift.active = true; spin = 1.1; oLight.on = 1; g.ui.toast('Sunlight stirs the old machinery'); } });
  S.triggers.push({ test: (p) => p.x > LX - 7 && p.x < LX + 2 && p.y < GY - 1 && !sunCrystal.awake, fn: (g) => g.ui.hint('cast') });
  S.updaters.push((dt, t) => { const k = sunCrystal.awake ? 1 : 0; spin = lerp(spin, 0.08 + k * 0.5, Math.min(1, dt * 0.5)); rings.forEach((r, i) => { r.rotation.x += dt * spin * (0.7 + i * 0.3); r.rotation.y += dt * spin * (0.5 - i * 0.22); r.rotation.z += dt * spin * 0.2 * (i - 1); }); sunMat.emissiveIntensity = lerp(sunMat.emissiveIntensity, 0.2 + k * 4.5, Math.min(1, dt)); });
  ctx.debugCastle = { LX, LZ, GY, gx0, gx1, gz0, gz1, lift, sunCrystal };
  S.fields.push(makeField({ count: 260, box: [34, 12, 16], color: 0xffe2a8, color2: 0xffc890, size: 0.06, speed: 0.25, mode: 'motes', power: 1.0, seed: 21 }));
  S.checkpoints.push({ pos: V(160.5, CY + 0.05, 0), r: 2.2 }, { pos: V(H.x0 + 3, CY + 0.05, -1.2), r: 2 }, { pos: V(gx1 - 3, GY + 0.05, LZ), r: 1.8 });

  // ---------------- the ruined stair tower ----------------
  const T = TOWER, th = 24 - T.bottom;
  { // back half of the round wall (inside faces the camera), left open at the gallery door and at the tunnel mouth
    const yB = T.bottom - 1, yT = 25;
    const arcWall = (th0, len, y0, y1) => {
      let g = new THREE.CylinderGeometry(T.r, T.r, y1 - y0, Math.max(3, Math.round(28 * len / Math.PI)), Math.max(1, Math.round((y1 - y0) / 3)), true, th0, len);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (th0 + uv.getX(i) * len) * (6 / Math.PI), (y0 + uv.getY(i) * (y1 - y0)) / 3.2);
      g = flip(g); ensureColor(g); const yc = (y0 + y1) / 2; paint(g, (p) => { const k = 0.62 + 0.38 * smooth(yB, yT, p.y + yc); return [k, k, k]; });
      const m = mat4([T.x, yc, T.z]); S.add(M.bricksIn, g, m); S.solid(g, m);
    };
    arcWall(Math.PI / 2 + 0.5, Math.PI - 1.0, yB, yT);
    arcWall(Math.PI / 2, 0.5, T.bottom + 4.6, yT);
    arcWall(1.5 * Math.PI - 0.5, 0.5, yB, T.top - 0.2);
    arcWall(1.5 * Math.PI - 0.5, 0.5, T.top + 4.2, yT);
    S.add(M.shingles, A.coneRoof(T.r + 1.6, 9), mat4([T.x, 24.4, T.z]));
    // carved frame around the tunnel mouth
    S.add(M.carvedClean, merge([xform(box(0.7, 4.8, 0.7, 0.06), { p: [T.x + T.r * Math.cos(0.5) - 0.1, T.bottom + 2.3, T.z - T.r * Math.sin(0.5) + 0.2] }), xform(box(0.8, 0.6, 3.4, 0.06), { p: [T.x + T.r - 0.15, T.bottom + 4.85, T.z - 1.3] })].map(ni)), null);
  }
  // rock the lower tower is cut into
  for (let i = 0; i < 22; i++) { const a = Math.PI + rng.range(-0.2, Math.PI + 0.2), rr = T.r + rng.range(1.6, 4.5); S.add(M.cliff, cl[i % 2], mat4([T.x + Math.cos(a) * rr, rng.range(T.bottom - 3, CY - 1.5), T.z + Math.sin(a) * rr - 0.5], [rng.range(-0.3, 0.3), rng.range(0, TAU), rng.range(-0.3, 0.3)], rng.range(2.6, 5))); }
  for (let i = 0; i < 16; i++) S.add(M.cliff, cl[i % 2], mat4([rng.range(206, 226), rng.range(T.bottom - 2, CY - 3.5), rng.range(-9, 6.5)], [rng.range(-0.3, 0.3), rng.range(0, TAU), rng.range(-0.3, 0.3)], rng.range(3.5, 6)));
  S.soup.wall([[225.3, -12], [225.3, 8]], T.bottom - 4, CY - 0.4);
  // central pillar with rune bands
  S.add(M.carvedClean, tube([V(0, T.bottom - 1, 0), V(0, 5, 0), V(0, 20, 0)], 1.15, { radial: 18, seg: 14, uRep: 4, vScale: 0.25, lobes: (t, a) => 1 + 0.03 * Math.cos(a * 9) }), mat4([T.x, 0, T.z]));
  S.solid(new THREE.CylinderGeometry(1.15, 1.15, 40, 10), mat4([T.x, T.bottom + 19, T.z]));
  const bands = [];
  for (let y = T.bottom + 2; y < T.top + 4; y += 3.6) { const g = xform(new THREE.TorusGeometry(1.19, 0.035, 5, 30), { r: [Math.PI / 2, 0, 0], p: [0, y, 0] }); bands.push(tintGlow(ni(g), y < CY ? 0x66ccff : 0xffc060, 1)); for (let k = 0; k < 5; k++) { const a = k / 5 * TAU; bands.push(xform(tintGlow(runeGlyph(Math.round(y * 7 + k), 0.34), y < CY ? 0x66ccff : 0xffc060, 1), { r: [0, a, 0], p: [Math.sin(a) * 1.19, y + 0.6, Math.cos(a) * 1.19] })); } }
  S.add(M.runeGlow, merge(bands), mat4([T.x, 0, T.z]), { cast: false });
  // landing at the gallery door, then the spiral
  A.floor(S, mat4([H.x1 + 0.9, T.top, T.z]), 2.6, 2.6, { t: 0.35, mat: M.flagstoneIn });
  const N = Math.round((T.top - T.bottom) / 0.2), dth = (5 * Math.PI) / N;
  for (let i = 1; i <= N; i++) {
    const th2 = Math.PI + i * dth, y = T.top - i * ((T.top - T.bottom) / N);
    const st2 = box(3.75, 0.2, 0.92, 0.035); const k = rng.range(0.78, 1.02); tint(st2, new THREE.Color(k, k, k));
    const m = mat4([T.x + Math.cos(th2) * 2.95, y - 0.1, T.z + Math.sin(th2) * 2.95], [0, -th2, 0]);
    S.add(M.stoneBlock, st2, m); S.solid(new THREE.BoxGeometry(3.75, 0.2, 1.0), m);
  }
  // unseen guards so the open front never drops the hero out of the tower
  { const R = T.r - 0.45, at = (a) => [T.x + Math.cos(a) * R, T.z + Math.sin(a) * R];
    const pts = [[H.x1 + 0.65, T.z + 1.45]]; for (let i = 0; i <= 14; i++) pts.push(at(Math.PI - 0.5 - (i / 14) * (Math.PI - 0.95)));
    S.soup.wall(pts, T.bottom - 2, T.top + 6);
    S.soup.wall([at(0.45), at(0.2), at(-0.05)], T.bottom + 4.6, T.top + 6);
    S.soup.wall([at(0.45), [236.0, T.z + 2.8], [236.0, 6.6]], T.bottom - 4, T.bottom + 8);
    S.soup.wall([[T.x + T.r * Math.cos(0.5), T.z - T.r * Math.sin(0.5)], [236.2, -12]], T.bottom - 4, T.bottom + 8); }
  A.floor(S, mat4([T.x, T.bottom, T.z]), T.r * 2 + 1, T.r * 2, { t: 0.6, mat: M.flagstoneIn });
  { const th3 = Math.PI + 58 * dth; wisp(S, T.x + Math.cos(th3) * 2.9, T.top - 58 * ((T.top - T.bottom) / N) + 2.6, T.z + Math.sin(th3) * 2.9); }
  for (let i = 0; i < 5; i++) { const y = T.top - 2 - i * 4.4, a = Math.PI + 0.5 + i * 0.6; A.lanternPost(S, mat4([T.x + Math.cos(a) * (T.r - 0.5), y - 2.6, T.z + Math.sin(a) * (T.r - 0.5)]), { h: 2.6, hang: true, chain: 0.01, lit: 1, color: i > 2 ? 0x7fd8ff : 0xffc46a, intensity: 7, dist: 10 }); }
  S.add(M.leaf, ivy(555, 5, 12, { density: 1.3, hang: true }), mat4([T.x - 1, CY + 9, T.z - T.r + 0.25]), { cast: false });
  S.checkpoints.push({ pos: V(H.x1 + 1.2, T.top + 0.05, T.z), r: 1.2 }, { pos: V(T.x + 3, T.bottom + 0.05, T.z), r: 2.2 });

  // ---------------- camera direction ----------------
  S.camKeys.push(
    { x: 157, dist: 15, pitch: 0.13, yaw: -0.12, fov: 42, lift: 2.4, z0: 0, zf: 0.45 },
    { x: 174, dist: 16.5, pitch: 0.2, yaw: 0.0, fov: 42, lift: 1.9, z0: -1, zf: 0.45 },
    { x: 190, dist: 15, pitch: 0.17, yaw: -0.18, fov: 42, lift: 2.2, z0: -1, zf: 0.45 },
    { x: 197, dist: 17.5, pitch: 0.15, yaw: -0.1, fov: 44, lift: 2.8, z0: -1.4, zf: 0.3 },
    { x: 220, dist: 17.5, pitch: 0.15, yaw: 0.1, fov: 44, lift: 2.6, z0: -1.4, zf: 0.3 },
    { x: 227, dist: 16.5, pitch: 0.12, yaw: 0.0, fov: 44, lift: 1.2, z0: T.z, zf: 0.2 },
    { x: 236, dist: 16.5, pitch: 0.1, yaw: 0.0, fov: 44, lift: 1.2, z0: T.z, zf: 0.2 },
  );
  // inside the tower: hold the camera on the tower's axis so the spiral reads clearly
  S.camZones.push({ test: (p) => p.x > H.x1 + 0.2 && p.x < 237 && p.y < T.top + 4, dist: 17, pitch: 0.08, yaw: 0, lift: 0.4, zf: 0.15, z0: T.z, lead: 0.4, side: (p) => T.x - p.x, blend: 1.6 });
  S.kill = () => T.bottom - 8;
}
