// Wren, the lantern-bearer — an original wayfarer built and animated entirely in code.
// Articulated rig with analytic leg IK, layered procedural animation (idle, walk, run,
// jump, land, climb, balance, push, interact, cast) and verlet secondary motion
// (scarf tails, ponytail, satchel).
import * as THREE from 'three';
import { TEX, enhance } from '../gfx/materials.js';
import { lathe, tube, box } from '../gen/geo.js';
import { lerp, clamp, damp, smooth, TAU, ensureColor, noise2, dampAngle } from '../core/util.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const L1 = 0.33, L2 = 0.33, ANKLE = 0.09, HIP_Y = L1 + L2 + ANKLE - 0.015, UA = 0.215, FA = 0.2;
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const X = V(1, 0, 0), DOWN = V(0, -1, 0), _w = new THREE.Vector3();

function cmat(texName, color, extra = {}, opts = {}, rep = 1) {
  const t = texName ? TEX[texName] : null;
  const m = new THREE.MeshStandardMaterial({ map: t ? t.map : null, normalMap: t ? t.normalMap : null, roughnessMap: t ? t.orm : null, color, roughness: 1, ...extra });
  if (m.normalMap) m.normalScale.set(0.7, 0.7);
  m.userData.uvRep = rep; // baked into each mesh's UVs (the textures are shared render targets)
  return enhance(m, { rim: 0.55, noNear: true, ...opts });
}

/** Limb hanging down -Y from its joint, tapered with rounded ends. */
function limb(r0, r1, len, segs = 10, uv = 3) {
  const g = lathe([[0, r0 * 0.7], [r0 * 0.75, r0 * 0.4], [r0, 0], [lerp(r0, r1, 0.5) * 1.04, -len * 0.5], [r1, -len], [r1 * 0.75, -len - r1 * 0.4], [0, -len - r1 * 0.7]], segs, { smoothN: 14, uRep: uv, vRep: uv * 1.5 });
  return g;
}
function mesh(geo, mat, parent, p = null, r = null, s = null) {
  const rep = mat.userData.uvRep || 1;
  if (rep !== 1 && geo.attributes.uv) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep, uv.getY(i) * rep); }
  const m = new THREE.Mesh(ensureColor(geo), mat);
  m.castShadow = true; m.receiveShadow = true;
  if (p) m.position.set(p[0], p[1], p[2]);
  if (r) m.rotation.set(r[0], r[1], r[2]);
  if (s) m.scale.set(s[0], s[1], s[2]);
  parent.add(m);
  return m;
}
/** Lengthens the back of a mantle-like lathe (toward -Z). */
function displaceBack(g, amt) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i), y = p.getY(i); const k = Math.max(0, -z / 0.25) * Math.max(0, -y / 0.22); p.setY(i, y - k * amt); p.setZ(i, z - k * amt * 0.35); }
  g.computeVertexNormals(); return g;
}
const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

class Chain {
  constructor(n, segLen) { this.n = n; this.seg = segLen; this.p = []; this.o = []; for (let i = 0; i < n; i++) { this.p.push(V()); this.o.push(V()); } this.init = false; }
  reset(anchor) { for (let i = 0; i < this.n; i++) { this.p[i].copy(anchor).add(V(0, -i * this.seg, 0)); this.o[i].copy(this.p[i]); } this.init = true; }
  step(dt, anchor, gravity, drag, wind, floorY, body, bodyR) {
    if (!this.init || this.p[0].distanceToSquared(anchor) > 9) this.reset(anchor);
    const p = this.p, o = this.o, dd = dt * dt;
    p[0].copy(anchor);
    for (let i = 1; i < this.n; i++) {
      _v.copy(p[i]).sub(o[i]).multiplyScalar(drag);
      o[i].copy(p[i]);
      p[i].add(_v); p[i].y -= gravity * dd; p[i].addScaledVector(wind, dd * (0.5 + i / this.n));
    }
    for (let it = 0; it < 3; it++) {
      for (let i = 1; i < this.n; i++) {
        _v.copy(p[i]).sub(p[i - 1]); const l = _v.length() || 1e-5;
        p[i].copy(p[i - 1]).addScaledVector(_v, this.seg / l);
        if (body) { _v.copy(p[i]).sub(body); const d = _v.length(); if (d < bodyR) p[i].copy(body).addScaledVector(_v, bodyR / (d || 1e-5)); }
        if (p[i].y < floorY + 0.03) p[i].y = floorY + 0.03;
      }
    }
  }
}

export class Character {
  constructor() {
    const root = this.root = new THREE.Group();
    const M = this.mats = {
      skin: cmat(null, 0xffbe98, { roughness: 0.6 }, { rim: 0.7 }),
      hair: cmat(null, 0x7a3418, { roughness: 0.48 }, { rim: 1.0 }),
      tunic: cmat('fabric', 0xe2a233, {}, {}, 3),
      trim: cmat('fabric', 0x1c8a80, {}, {}, 3),
      scarf: cmat('fabric', 0xcc2f2c, { side: THREE.DoubleSide }, { rim: 0.7 }, 5),
      pants: cmat('fabric', 0x40324a, {}, {}, 3),
      leather: cmat('leather', 0x70431f, { roughness: 0.9 }, {}),
      leatherDark: cmat('leather', 0x3d2413, { roughness: 0.9 }, {}),
      gold: cmat('metal', 0xf0bc4c, { metalness: 1, roughness: 0.55, }, { rim: 0.4 }),
      wood: cmat('wood', 0x8a6238, {}, {}),
      white: cmat(null, 0xffffff, { roughness: 0.25 }, { rim: 0 }),
      iris: cmat(null, 0x1c8f70, { roughness: 0.2 }, { rim: 0 }),
      dark: cmat(null, 0x1a0f0c, { roughness: 0.5 }, { rim: 0 }),
      mouth: cmat(null, 0x8c2f2f, { roughness: 0.6 }, { rim: 0 }),
      crystal: new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x7fdcff, emissiveIntensity: 3.2, roughness: 0.15, metalness: 0 }),
      shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    };
    enhance(M.crystal, { noNear: true });

    // ---------------- skeleton ----------------
    const hips = this.hips = grp(root, 0, HIP_Y, 0);
    const spine = this.spine = grp(hips, 0, 0.06, 0);
    const chest = this.chest = grp(spine, 0, 0.15, 0);
    const neck = this.neck = grp(chest, 0, 0.175, 0);
    const head = this.head = grp(neck, 0, 0.045, 0);
    const FAB = 9;

    // pelvis + flared tunic skirt (with gold-stitched teal hem)
    this.skirt = grp(hips, 0, 0.05, 0);
    mesh(lathe([[0.122, 0.06], [0.14, 0.0], [0.178, -0.09], [0.232, -0.2], [0.245, -0.235], [0.228, -0.24], [0.13, -0.1]], 20, { uRep: FAB, vRep: 3 }), M.tunic, this.skirt, null, null, [1, 1, 0.84]);
    mesh(lathe([[0.238, -0.196], [0.252, -0.214], [0.25, -0.243], [0.226, -0.246]], 20, { uRep: FAB + 3 }), M.trim, this.skirt, null, null, [1, 1, 0.84]);
    mesh(lathe([[0.243, -0.19], [0.247, -0.196], [0.243, -0.202]], 20), M.gold, this.skirt, null, null, [1, 1, 0.84]);
    mesh(lathe([[0.1, -0.15], [0.118, -0.03], [0.11, 0.05]], 12, { uRep: FAB }), M.pants, hips, null, null, [1, 1, 0.85]);
    // belt, buckle, satchel
    mesh(new THREE.TorusGeometry(0.132, 0.024, 8, 22), M.leatherDark, hips, [0, 0.07, 0], [Math.PI / 2, 0, 0], [1, 0.84, 1.15]);
    mesh(box(0.062, 0.062, 0.022, 0.012), M.gold, hips, [0, 0.07, 0.112]);
    mesh(box(0.03, 0.03, 0.03, 0.008), M.leatherDark, hips, [0, 0.07, 0.118]);
    this.satchel = grp(hips, -0.155, 0.05, -0.02);
    mesh(box(0.085, 0.16, 0.19, 0.035), M.leather, this.satchel, [-0.04, -0.115, 0]);
    mesh(box(0.094, 0.085, 0.2, 0.03), M.leatherDark, this.satchel, [-0.042, -0.065, 0]);
    mesh(box(0.014, 0.036, 0.036, 0.006), M.gold, this.satchel, [-0.09, -0.095, 0]);
    // torso
    mesh(lathe([[0.118, -0.03], [0.12, 0.05], [0.146, 0.18], [0.15, 0.26], [0.118, 0.325], [0.06, 0.355], [0.045, 0.38]], 18, { smoothN: 16, uRep: FAB, vRep: 4 }), M.tunic, spine, null, null, [1, 1, 0.76]);
    mesh(box(0.04, 0.44, 0.022, 0.009), M.leather, spine, [0.02, 0.16, 0.103], [0.06, 0, 0.72]);
    mesh(box(0.04, 0.44, 0.022, 0.009), M.leather, spine, [0.02, 0.16, -0.103], [-0.06, 0, 0.72]);
    // mantle: a short travelling capelet over the shoulders, longer at the back
    this.mantle = grp(chest, 0, 0.232, -0.005);
    const mg = lathe([[0.07, 0.035], [0.1, 0.02], [0.175, -0.05], [0.232, -0.15], [0.25, -0.215], [0.238, -0.222], [0.16, -0.06]], 22, { uRep: FAB + 3, vRep: 3 });
    displaceBack(mg, 0.07);
    mesh(mg, M.trim, this.mantle, null, null, [1, 1, 0.8]);
    const mh = lathe([[0.243, -0.178], [0.257, -0.198], [0.253, -0.224], [0.236, -0.226]], 22, { uRep: FAB });
    displaceBack(mh, 0.07);
    mesh(mh, M.gold, this.mantle, null, null, [1, 1, 0.8]);
    mesh(new THREE.SphereGeometry(0.026, 10, 8), M.gold, this.mantle, [0.03, -0.075, 0.152], null, [1, 1, 0.5]); // clasp
    // scarf: thick wrap around the neck
    mesh(new THREE.TorusGeometry(0.088, 0.054, 10, 22), M.scarf, chest, [0, 0.195, 0.008], [Math.PI / 2 - 0.14, 0, 0], [1.14, 1, 1.3]);
    mesh(new THREE.TorusGeometry(0.074, 0.043, 8, 18), M.scarf, chest, [0.015, 0.238, 0.012], [Math.PI / 2 + 0.16, 0.1, 0], [1.1, 1, 1.22]);
    mesh(new THREE.SphereGeometry(0.055, 10, 8), M.scarf, chest, [-0.075, 0.185, -0.1], null, [1, 0.9, 0.8]);

    // ---------------- head ----------------
    mesh(lathe([[0.043, -0.03], [0.047, 0.07]], 10), M.skin, neck, [0, -0.04, 0]);
    const HY = 0.165; // head centre above the head joint
    mesh(lathe([[0, -0.186], [0.07, -0.176], [0.126, -0.132], [0.166, -0.062], [0.181, 0.02], [0.172, 0.092], [0.14, 0.152], [0.08, 0.19], [0, 0.2]], 22, { smoothN: 22 }), M.skin, head, [0, HY, 0], null, [1, 1, 1.03]);
    const face = this.face = grp(head, 0, HY, 0);
    for (const sx of [1, -1]) mesh(new THREE.SphereGeometry(0.036, 8, 6), M.skin, face, [0.176 * sx, -0.012, -0.012], null, [0.45, 1, 0.8]);
    // eyes
    this.eyes = [];
    for (const sx of [1, -1]) {
      const e = grp(face, 0.074 * sx, 0.0, 0.15);
      e.rotation.y = 0.26 * sx;
      const ball = grp(e);
      mesh(new THREE.SphereGeometry(0.045, 16, 12), M.white, ball, null, null, [0.88, 1.08, 0.4]);
      const iris = mesh(new THREE.SphereGeometry(0.032, 14, 10), M.iris, ball, [0, -0.004, 0.0105], null, [1, 1.1, 0.36]);
      const pupil = mesh(new THREE.SphereGeometry(0.018, 10, 8), M.dark, ball, [0, -0.004, 0.0175], null, [1, 1.15, 0.36]);
      const hl = mesh(new THREE.SphereGeometry(0.0085, 6, 5), M.shine, ball, [0.012, 0.014, 0.023]);
      const hl2 = mesh(new THREE.SphereGeometry(0.0045, 6, 4), M.shine, ball, [-0.011, -0.016, 0.022]);
      hl.castShadow = hl2.castShadow = false;
      const lash = mesh(new THREE.TorusGeometry(0.043, 0.0065, 5, 12, Math.PI * 0.74), M.dark, e, [0, 0.004, 0.012], [0, 0, Math.PI * 0.13 + (sx > 0 ? 0.08 : -0.08)], [0.92, 1.1, 1]);
      const brow = mesh(box(0.072, 0.015, 0.016, 0.007), M.hair, face, [0.078 * sx, 0.084, 0.158], [0, 0.28 * sx, 0.14 * sx]);
      this.eyes.push({ g: e, ball, iris, pupil, lash, brow, sx, browY: 0.084 });
    }
    mesh(new THREE.SphereGeometry(0.015, 8, 6), cmat(null, 0xf7ae8a, { roughness: 0.6 }, { rim: 0.4 }), face, [0, -0.05, 0.181], null, [0.9, 0.8, 0.8]); // nose
    this.mouth = mesh(new THREE.TorusGeometry(0.024, 0.0055, 5, 10, Math.PI * 0.62), M.mouth, face, [0, -0.092, 0.166], [0.25, 0, Math.PI + Math.PI * 0.19]);
    const blush = cmat(null, 0xf59a84, { roughness: 0.7 }, { rim: 0 });
    for (const sx of [1, -1]) { const c = mesh(new THREE.SphereGeometry(0.03, 8, 6), blush, face, [0.122 * sx, -0.066, 0.123], [0, 0.55 * sx, 0], [1, 0.55, 0.2]); c.castShadow = false; }
    // hair: full cap, swept fringe, face-framing locks, back volume, cowlick and ponytail
    mesh(new THREE.SphereGeometry(0.2, 22, 16, 0, TAU, 0, Math.PI * 0.6), M.hair, head, [0, HY + 0.02, -0.02], [-0.42, 0, 0], [1.02, 1.0, 1.06]);
    mesh(new THREE.SphereGeometry(0.17, 14, 10), M.hair, head, [0, HY - 0.02, -0.07], null, [1.05, 1.0, 0.9]);
    const lock = (pts, r0, sq = 0.5) => tube(pts.map((p) => V(p[0], p[1] + HY, p[2])), (t) => r0 * (0.55 + 0.9 * t) * (1 - t * t * 0.92) + 0.003, { radial: 7, seg: 7, uRep: 2, vScale: 3, squash: sq });
    // fringe sweeping to the hero's left (+x)
    for (const [x, sweep, len, r] of [[-0.135, 0.05, 0.1, 0.05], [-0.085, 0.07, 0.125, 0.056], [-0.03, 0.08, 0.14, 0.06], [0.03, 0.085, 0.13, 0.058], [0.085, 0.07, 0.11, 0.054], [0.135, 0.03, 0.09, 0.05]]) {
      mesh(lock([[x * 0.75, 0.185, 0.07], [x * 0.95, 0.165, 0.15], [x + sweep * 0.5, 0.165 - len * 0.6, 0.19], [x + sweep, 0.16 - len, 0.185]], r), M.hair, head);
    }
    for (const sx of [1, -1]) {
      mesh(lock([[0.14 * sx, 0.14, 0.07], [0.186 * sx, 0.06, 0.1], [0.19 * sx, -0.05, 0.105], [0.165 * sx, -0.15, 0.115]], 0.05), M.hair, head);
      mesh(lock([[0.15 * sx, 0.12, -0.02], [0.2 * sx, 0.02, 0.0], [0.195 * sx, -0.09, 0.01], [0.17 * sx, -0.17, 0.03]], 0.058), M.hair, head);
      mesh(lock([[0.12 * sx, 0.1, -0.12], [0.165 * sx, -0.02, -0.15], [0.15 * sx, -0.13, -0.14], [0.11 * sx, -0.2, -0.12]], 0.066), M.hair, head);
    }
    mesh(lock([[0, 0.1, -0.16], [0, -0.02, -0.2], [0, -0.13, -0.18], [0, -0.2, -0.14]], 0.075), M.hair, head);
    mesh(lock([[0.02, 0.2, -0.02], [0.03, 0.27, -0.0], [0.07, 0.3, 0.03], [0.12, 0.275, 0.05]], 0.034, 0.8), M.hair, head); // cowlick
    mesh(new THREE.TorusGeometry(0.036, 0.015, 6, 12), M.gold, head, [0, HY + 0.085, -0.2], [0.6, 0, 0]);
    this.ponyAnchor = grp(head, 0, HY + 0.08, -0.215);
    this.pony = new Chain(6, 0.075);
    this.ponyR = [0.036, 0.062, 0.066, 0.056, 0.038, 0.006];
    {
      const n = this.pony.n, rad = 8, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * rad * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * rad * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * rad * 2), 2));
      const col = new Float32Array(n * rad * 3).fill(1); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const idx = [];
      for (let i = 0; i < n - 1; i++) for (let j = 0; j < rad; j++) { const a = i * rad + j, b2 = i * rad + (j + 1) % rad, c = a + rad, d = b2 + rad; idx.push(a, c, b2, b2, c, d); }
      g.setIndex(idx);
      this.ponyMesh = new THREE.Mesh(g, M.hair); this.ponyMesh.frustumCulled = false; this.ponyMesh.castShadow = true;
    }

    // ---------------- arms ----------------
    this.arm = {};
    for (const [side, sx] of [['L', 1], ['R', -1]]) {
      const sh = grp(chest, 0.155 * sx, 0.11, 0);
      mesh(new THREE.SphereGeometry(0.066, 10, 8), M.tunic, sh, [0, -0.005, 0]);
      mesh(limb(0.058, 0.056, UA - 0.02, 10, 5), M.tunic, sh);
      const el = grp(sh, 0, -UA, 0);
      // bell sleeve with a turned cuff
      mesh(lathe([[0, 0.04], [0.04, 0.03], [0.056, 0], [0.064, -0.08], [0.076, -0.145], [0.07, -0.15], [0.04, -0.1]], 12, { smoothN: 12, uRep: 5, vRep: 2 }), M.tunic, el);
      mesh(lathe([[0.074, -0.118], [0.081, -0.13], [0.079, -0.152], [0.066, -0.154]], 12, { uRep: 5 }), M.trim, el);
      mesh(limb(0.04, 0.038, FA - 0.03, 8), M.leather, el, [0, -0.02, 0]);
      const hand = grp(el, 0, -FA, 0);
      mesh(new THREE.SphereGeometry(0.05, 10, 8), M.leather, hand, [0, -0.035, 0], null, [0.82, 1.2, 0.62]);
      mesh(new THREE.SphereGeometry(0.024, 8, 6), M.leather, hand, [-0.034 * sx * -1 - 0.0, -0.022, 0.026], null, [0.9, 1.5, 0.9]);
      mesh(lathe([[0.044, 0.02], [0.05, 0.0], [0.046, -0.02]], 10), M.leatherDark, hand, [0, 0.012, 0]);
      this.arm[side] = { sh, el, hand, sx };
    }
    // staff with lantern crystal (right hand)
    const staff = this.staff = grp(this.arm.R.hand, 0, -0.04, 0.012);
    this.staffInner = grp(staff);
    const SH = 0.98; // crystal height above the grip
    mesh(tube([V(0, -0.66, 0), V(0.014, -0.2, 0.012), V(-0.012, 0.3, -0.01), V(0.008, SH - 0.13, 0.004)], (t) => 0.023 - t * 0.005, { radial: 8, seg: 10, uRep: 1, vScale: 1.2, capStart: true }), M.wood, this.staffInner);
    mesh(lathe([[0.026, 0], [0.034, 0.022], [0.024, 0.055]], 8), M.gold, this.staffInner, [0, SH - 0.17, 0]);
    mesh(lathe([[0.026, 0], [0.031, 0.035], [0.024, 0.07]], 8, { uRep: 2 }), M.leatherDark, this.staffInner, [0, -0.07, 0]);
    mesh(lathe([[0.02, 0], [0.027, -0.03], [0.012, -0.06]], 8), M.gold, this.staffInner, [0, -0.62, 0]);
    mesh(new THREE.TorusGeometry(0.098, 0.015, 8, 22, Math.PI * 1.36), M.gold, this.staffInner, [0, SH, 0], [0, 0, Math.PI * 0.5 + Math.PI * 0.32]);
    for (const a of [Math.PI * 0.5 + Math.PI * 0.32, Math.PI * 0.5 + Math.PI * 1.68]) mesh(new THREE.SphereGeometry(0.02, 8, 6), M.gold, this.staffInner, [Math.cos(a) * 0.098, SH + Math.sin(a) * 0.098, 0]);
    mesh(new THREE.SphereGeometry(0.02, 8, 6), M.gold, this.staffInner, [0, SH - 0.105, 0]);
    this.crystalY = SH;
    this.crystal = mesh(new THREE.OctahedronGeometry(0.056, 0), M.crystal, this.staffInner, [0, SH, 0], null, [0.72, 1.4, 0.72]);
    this.crystal.castShadow = false;
    this.lantern = new THREE.PointLight(0x9fe4ff, 2.2, 7.5, 1.7);
    this.lantern.position.set(0, SH, 0);
    this.staffInner.add(this.lantern);
    const haloMat = new THREE.SpriteMaterial({ color: 0x8fe0ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, map: makeGlowTex() });
    this.halo = new THREE.Sprite(haloMat); this.halo.scale.setScalar(0.55); this.halo.position.set(0, SH, 0);
    this.staffInner.add(this.halo);

    // ---------------- legs ----------------
    this.leg = {};
    for (const [side, sx] of [['L', 1], ['R', -1]]) {
      const th = grp(hips, 0.082 * sx, -0.02, 0);
      mesh(limb(0.086, 0.076, L1 - 0.03, 12, 5), M.pants, th);
      const sn = grp(th, 0, -L1, 0);
      mesh(new THREE.SphereGeometry(0.073, 10, 8), M.pants, sn, [0, 0.0, 0.004]);
      mesh(limb(0.07, 0.06, L2 - 0.02, 12, 2), M.leather, sn, [0, -0.03, 0]);
      mesh(lathe([[0.066, 0.0], [0.088, -0.02], [0.092, -0.06], [0.083, -0.11], [0.07, -0.115]], 14, { uRep: 3 }), M.leatherDark, sn, [0, -0.012, 0]);
      mesh(lathe([[0.088, 0], [0.093, -0.012], [0.088, -0.024]], 14), M.gold, sn, [0, -0.062, 0]);
      const ft = grp(sn, 0, -L2, 0);
      mesh(box(0.118, 0.1, 0.2, 0.046), M.leather, ft, [0, -0.04, 0.035]);
      mesh(new THREE.SphereGeometry(0.066, 10, 8), M.leather, ft, [0, -0.038, 0.135], null, [0.93, 0.78, 1.25]);
      mesh(box(0.124, 0.026, 0.285, 0.012), M.leatherDark, ft, [0, -0.079, 0.065]);
      this.leg[side] = { th, sn, ft, sx, hip: V(0.082 * sx, -0.02, 0), target: V(0.09 * sx, ANKLE, 0), pitch: 0 };
    }

    // ---------------- scarf tails (verlet ribbons) ----------------
    this.scarfAnchor = [grp(chest, -0.095, 0.18, -0.125), grp(chest, -0.055, 0.175, -0.14)];
    this.tails = [new Chain(11, 0.085), new Chain(9, 0.08)];
    this.tailMesh = this.tails.map((c) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(c.n * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(c.n * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const uv = new Float32Array(c.n * 4), col = new Float32Array(c.n * 6), idx = [];
      for (let i = 0; i < c.n; i++) {
        uv.set([0, i * 1.2, 1.8, i * 1.2], i * 4);
        const k = i >= c.n - 1 ? [0.8, 0.62, 0.36] : [1, 1, 1];
        col.set([...k, ...k], i * 6);
        if (i < c.n - 1) { const q = i * 2; idx.push(q, q + 1, q + 3, q, q + 3, q + 2); }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx);
      const mm = M.scarf.clone(); mm.vertexColors = true; enhance(mm, { rim: 0.7, noNear: true });
      const m = new THREE.Mesh(g, mm); m.frustumCulled = false; m.castShadow = true;
      return m;
    });
    this.extras = new THREE.Group(); // world-space children (tails) — added to the scene by the owner
    this.tailMesh.forEach((m) => this.extras.add(m));
    this.extras.add(this.ponyMesh);

    // ---------------- animation state ----------------
    this.t = 0; this.phase = 0; this.w = { move: 0, run: 0, air: 0, climb: 0, bal: 0, push: 0, cast: 0, act: 0 };
    this.land = 0; this.blink = 0; this.nextBlink = 2; this.lookYaw = 0; this.leanRoll = 0; this.leanPitch = 0; this.climbPhase = 0;
    this.hipDrop = 0; this.hipVel = 0; this.satSwing = 0; this.satVel = 0; this.skirtX = 0; this.skirtZ = 0;
    this.castGlow = 0; this.prevVel = V(); this.wind = V();
    this.pose = {};
    this.root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  }

  /** s: { speed, maxSpeed, velY, grounded, climbing, climbV, climbH, balance, pushing, cast (0..1|-1), act (0..1|-1), yawRate, landed, accel:Vector3(local), floorY, dt } */
  update(dt, s) {
    this.t += dt;
    const t = this.t, w = this.w;
    const sp = s.speed, run = clamp((sp - 2.4) / 2.6, 0, 1);
    w.move = damp(w.move, s.grounded && sp > 0.15 && !s.climbing ? clamp(sp / 1.4, 0, 1) : 0, 12, dt);
    w.run = damp(w.run, run, 8, dt);
    w.air = damp(w.air, !s.grounded && !s.climbing ? 1 : 0, 14, dt);
    w.climb = damp(w.climb, s.climbing ? 1 : 0, 12, dt);
    w.bal = damp(w.bal, s.balance ? 1 : 0, 6, dt);
    w.push = damp(w.push, s.pushing ? 1 : 0, 10, dt);
    w.cast = damp(w.cast, s.cast >= 0 ? 1 : 0, 14, dt);
    w.act = damp(w.act, s.act >= 0 ? 1 : 0, 12, dt);
    if (s.landed) { this.hipVel -= Math.min(3.2, s.landed * 0.34); }
    // landing squash spring
    this.hipVel += (-this.hipDrop * 190 - this.hipVel * 17) * dt; this.hipDrop += this.hipVel * dt;
    this.hipDrop = clamp(this.hipDrop, -0.26, 0.06);

    // ---- gait phase (distance driven, so feet never skate)
    const stride = lerp(0.62, 1.32, run) * (1 - 0.3 * w.bal);
    if (s.grounded && !s.climbing) this.phase = (this.phase + (sp * dt) / (2 * stride)) % 1;
    if (s.climbing) this.climbPhase += (Math.abs(s.climbV) + Math.abs(s.climbH) * 0.7) * dt * 1.25;
    const ph = this.phase * TAU;
    const duty = lerp(0.62, 0.4, w.run);
    const m = w.move * (1 - w.air) * (1 - w.climb);

    // ---- hips
    const bob = m * (lerp(0.018, 0.05, w.run) * Math.cos(ph * 2 + 0.6));
    const idleBreath = Math.sin(t * 1.6) * 0.5 + 0.5;
    const crouch = w.cast * 0.02 + w.push * 0.06 + w.bal * 0.03;
    let hipY = HIP_Y - 0.012 - lerp(0.0, 0.035, w.run) * m + bob + this.hipDrop - crouch - idleBreath * 0.004 * (1 - m);
    hipY += w.air * 0.02;
    this.hips.position.set(Math.sin(ph) * 0.018 * m * (1 - w.run), hipY, 0);
    const leanF = m * lerp(0.06, 0.3, w.run) + w.push * 0.45 + w.air * clamp(-s.velY * 0.012, -0.12, 0.2) - w.cast * 0.1;
    this.leanPitch = damp(this.leanPitch, leanF + clamp(s.accel.z * 0.012, -0.12, 0.16), 9, dt);
    this.leanRoll = damp(this.leanRoll, clamp(-s.yawRate * 0.07 * (0.4 + run), -0.28, 0.28) + w.bal * Math.sin(t * 2.3) * 0.11, 8, dt);
    this.hips.rotation.set(this.leanPitch * 0.55, Math.sin(ph) * 0.16 * m, this.leanRoll * 0.5 + Math.sin(ph) * 0.035 * m);
    this.spine.rotation.set(this.leanPitch * 0.3 + idleBreath * 0.012, -Math.sin(ph) * 0.2 * m, this.leanRoll * 0.3 - w.bal * Math.sin(t * 2.3 + 0.6) * 0.12);
    this.chest.rotation.set(this.leanPitch * 0.15 - w.cast * 0.16 - w.climb * 0.1, -Math.sin(ph) * 0.14 * m, this.leanRoll * 0.2);
    this.chest.scale.setScalar(1 + idleBreath * 0.012);
    // head: stabilised, looks where it's going
    this.lookYaw = damp(this.lookYaw, clamp(s.yawRate * 0.12, -0.5, 0.5) + (m < 0.1 && w.air < 0.1 ? Math.sin(t * 0.37) * 0.22 + Math.sin(t * 0.13 + 1.3) * 0.12 : 0), 5, dt);
    this.neck.rotation.set(-this.leanPitch * 0.75 + w.climb * -0.35 + w.air * clamp(s.velY * 0.02, -0.25, 0.18) - w.cast * 0.22, this.lookYaw * 0.5, -this.leanRoll * 0.6);
    this.head.rotation.set(Math.sin(t * 0.9) * 0.02 * (1 - m), this.lookYaw * 0.5, Math.sin(t * 0.5) * 0.015);

    // ---- legs: foot targets in root space -> IK
    this.hips.updateMatrix();
    _q.copy(this.hips.quaternion).invert();
    for (const side of ['L', 'R']) {
      const lg = this.leg[side], off = side === 'L' ? 0 : 0.5;
      const p = (this.phase + off) % 1;
      let fx = 0.085 * lg.sx, fy = ANKLE, fz = 0, pitch = 0;
      const half = stride * 0.5 * m;
      if (p < duty) { const k = p / duty; fz = lerp(half, -half, k); pitch = lerp(-0.22, 0.38, k * k) * m * (0.5 + 0.5 * w.run); fy += Math.max(0, k - 0.75) * 0.1 * m; }
      else { const k = (p - duty) / (1 - duty), e = k * k * (3 - 2 * k); fz = lerp(-half, half, e); fy += Math.sin(k * Math.PI) * lerp(0.1, 0.3, w.run) * m + (1 - k) * 0.03 * m; pitch = lerp(0.55, -0.25, e) * m * (0.6 + 0.4 * w.run); fz -= Math.sin(k * Math.PI) * 0.05 * w.run; }
      // idle stance
      fx += (1 - m) * 0.02 * lg.sx; fz += (1 - m) * (lg.sx > 0 ? 0.035 : -0.03);
      // balance: feet in line
      fx = lerp(fx, 0.02 * lg.sx, w.bal);
      // airborne
      if (w.air > 0.01) {
        const up = clamp(s.velY / 9, -1, 1);
        const ax = 0.09 * lg.sx, lead = lg.sx > 0 ? 1 : -1;
        const ay = HIP_Y - 0.44 + (up > 0 ? (lead > 0 ? 0.24 : 0.02) * up : -0.1 * up * (lead > 0 ? 0.3 : -0.6)) + 0.1;
        const az = (lead > 0 ? 0.17 : -0.2) * (0.5 + 0.5 * Math.abs(up)) + Math.sin(t * 9 + lead) * 0.012;
        fx = lerp(fx, ax, w.air); fy = lerp(fy, ay + this.hipDrop, w.air); fz = lerp(fz, az, w.air); pitch = lerp(pitch, 0.5, w.air);
      }
      if (w.climb > 0.01) {
        const cp = this.climbPhase + (lg.sx > 0 ? 0 : Math.PI);
        fx = lerp(fx, 0.12 * lg.sx, w.climb); fy = lerp(fy, 0.3 + Math.sin(cp) * 0.16, w.climb); fz = lerp(fz, 0.2, w.climb); pitch = lerp(pitch, 0.5, w.climb);
      }
      if (w.push > 0.01) fz -= 0.16 * w.push;
      if (w.cast > 0.01) { fx += 0.05 * lg.sx * w.cast; fz += (lg.sx > 0 ? 0.1 : -0.12) * w.cast; }
      lg.target.set(fx, fy, fz);
      // to hips-local
      _v.set(fx, fy, fz).sub(this.hips.position).applyQuaternion(_q).sub(lg.hip);
      const dist = clamp(_v.length(), 0.14, L1 + L2 - 0.004);
      const a1 = Math.acos(clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1));
      const knee = Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1));
      _v.normalize();
      lg.th.quaternion.setFromUnitVectors(DOWN, _v).multiply(_q2.setFromAxisAngle(X, -a1));
      lg.sn.quaternion.setFromAxisAngle(X, knee);
      lg.ft.quaternion.copy(lg.th.quaternion).multiply(lg.sn.quaternion).invert().multiply(_q2.setFromAxisAngle(X, pitch)).premultiply(_q2.set(0, 0, 0, 1));
      lg.ft.quaternion.multiply(_q2.copy(_q)); // keep sole level relative to the root, not the swaying hips
    }

    // ---- arms (FK)
    const swing = Math.sin(ph) * lerp(0.5, 0.95, w.run) * m;
    const elbowRun = lerp(0.25, 1.35, w.run) * m + 0.18;
    const A = this.arm;
    // left arm (free)
    let lx = swing + 0.05, lz = 0.13 + 0.05 * m, lel = -(elbowRun + Math.max(0, -swing) * 0.4), ly = 0;
    // right arm (carries the staff: steadier)
    let rx = -swing * 0.45 - 0.42 - 0.2 * w.run * m, rz = -0.16, rel = -(1.0 + 0.25 * w.run * m), ry = 0;
    const airUp = clamp(s.velY / 9, -1, 1);
    if (w.air > 0.01) {
      lx = lerp(lx, airUp > 0 ? -0.9 : -1.9 + Math.sin(t * 11) * 0.08, w.air); lz = lerp(lz, airUp > 0 ? 0.6 : 1.15, w.air); lel = lerp(lel, -0.5, w.air);
      rx = lerp(rx, airUp > 0 ? -0.5 : -1.5, w.air); rz = lerp(rz, airUp > 0 ? -0.4 : -0.9, w.air); rel = lerp(rel, -0.8, w.air);
    }
    if (w.bal > 0.01) {
      const wob = Math.sin(t * 2.3) * 0.3 + Math.sin(t * 3.7) * 0.12;
      lx = lerp(lx, 0.1, w.bal); lz = lerp(lz, 1.3 + wob, w.bal); lel = lerp(lel, -0.25, w.bal);
      rx = lerp(rx, -0.1, w.bal); rz = lerp(rz, -1.15 + wob, w.bal); rel = lerp(rel, -0.35, w.bal);
    }
    if (w.push > 0.01) { lx = lerp(lx, -1.25, w.push); lz = lerp(lz, 0.1, w.push); lel = lerp(lel, -0.5, w.push); rx = lerp(rx, -1.15, w.push); rel = lerp(rel, -0.6, w.push); }
    if (w.climb > 0.01) {
      const cp = this.climbPhase;
      lx = lerp(lx, -2.45 + Math.sin(cp + Math.PI) * 0.45, w.climb); lz = lerp(lz, 0.25, w.climb); lel = lerp(lel, -0.6 - Math.sin(cp + Math.PI) * 0.4, w.climb);
      rx = lerp(rx, -2.45 + Math.sin(cp) * 0.45, w.climb); rz = lerp(rz, -0.25, w.climb); rel = lerp(rel, -0.6 - Math.sin(cp) * 0.4, w.climb);
    }
    if (w.act > 0.01) { const k = Math.sin(clamp(s.act, 0, 1) * Math.PI); lx = lerp(lx, -1.35, w.act * k); lel = lerp(lel, -0.25, w.act * k); lz = lerp(lz, 0.05, w.act * k); }
    let castK = 0;
    if (w.cast > 0.01) {
      const c = clamp(s.cast, 0, 1);
      // wind-up (0..0.35), release (0.35..0.55), settle
      const up = smooth(0, 0.3, c) * (1 - smooth(0.62, 1, c));
      const thrust = smooth(0.3, 0.42, c) * (1 - smooth(0.5, 0.9, c));
      castK = up;
      rx = lerp(rx, -2.75 + thrust * 1.1, w.cast * up); rz = lerp(rz, -0.25, w.cast * up); rel = lerp(rel, -0.25 - thrust * 0.2, w.cast * up);
      lx = lerp(lx, -0.6 - thrust * 0.7, w.cast * up); lz = lerp(lz, 0.9 - thrust * 0.5, w.cast * up); lel = lerp(lel, -0.35, w.cast * up);
      this.castGlow = Math.max(this.castGlow, thrust);
    }
    this.castGlow = damp(this.castGlow, 0, 3, dt);
    A.L.sh.rotation.set(lx, ly, lz); A.L.el.rotation.set(lel, 0, 0); A.L.hand.rotation.set(-0.1, 0, 0);
    A.R.sh.rotation.set(rx, ry, rz); A.R.el.rotation.set(rel, 0, 0);
    // staff: keep it close to upright in root space whatever the arm is doing
    this.root.updateMatrixWorld(true);
    const tilt = 0.14 + 0.32 * w.run * m + w.air * 0.25 + w.climb * -0.1;
    const want = _q.setFromEuler(new THREE.Euler(tilt - castK * 0.5 * w.cast + Math.sin(ph * 2) * 0.03 * m, 0, 0.08 + Math.sin(ph) * 0.05 * m));
    const handWorld = A.R.hand.getWorldQuaternion(_q2);
    const rootWorld = this.root.getWorldQuaternion(new THREE.Quaternion());
    this.staff.quaternion.copy(handWorld.invert()).multiply(rootWorld).multiply(want);
    this.staffInner.position.y = lerp(-0.1, 0.12, w.climb) - 0.12 * w.cast * castK;
    // crystal glow
    const glow = 1 + this.castGlow * 5 + Math.sin(t * 2.1) * 0.12;
    this.mats.crystal.emissiveIntensity = 3.0 * glow * (this.glowScale ?? 1);
    this.lantern.intensity = (this.lanternBase ?? 2.2) * (1 + this.castGlow * 3);
    this.halo.scale.setScalar(0.5 + this.castGlow * 0.9 + Math.sin(t * 2.1) * 0.03);
    this.crystal.rotation.y = t * 1.2; this.crystal.position.y = this.crystalY + Math.sin(t * 2.4) * 0.008;

    // ---- face
    this.nextBlink -= dt;
    if (this.nextBlink < 0) { this.blink = 1; this.nextBlink = 1.8 + Math.random() * 3.5; }
    this.blink = Math.max(0, this.blink - dt * 7);
    const closed = Math.sin(this.blink * Math.PI);
    const effort = Math.max(w.push, w.climb * 0.5, w.cast * castK);
    const joy = w.air * (airUp > 0 ? 1 : 0.4);
    const shut = Math.max(closed, effort * 0.3);
    for (const e of this.eyes) {
      e.ball.scale.y = 1 - shut * 0.92;
      e.lash.position.y = lerp(0.004, -0.03, shut);
      e.brow.position.y = e.browY + joy * 0.014 - effort * 0.016;
      e.brow.rotation.z = (0.14 - effort * 0.42 + joy * 0.1) * e.sx;
      e.iris.position.x = e.pupil.position.x = clamp(this.lookYaw * 0.025, -0.009, 0.009);
    }
    this.mouth.scale.set(1 + joy * 0.25, 1 + joy * 0.9 - effort * 0.5, 1);

    // ---- secondary: skirt + satchel inertia
    const ax = clamp(s.accel.x, -30, 30), az = clamp(s.accel.z, -30, 30);
    this.skirtX = damp(this.skirtX, clamp(-az * 0.012 - sp * 0.03, -0.3, 0.3) + Math.sin(ph * 2) * 0.05 * m, 7, dt);
    this.skirtZ = damp(this.skirtZ, clamp(ax * 0.012, -0.25, 0.25), 7, dt);
    this.skirt.rotation.set(this.skirtX - this.leanPitch * 0.3, 0, this.skirtZ);
    this.mantle.rotation.set(this.skirtX * 0.5 - this.leanPitch * 0.25, 0, this.skirtZ * 0.5);
    const lift = Math.max(0, -Math.min(this.arm.L.sh.rotation.x, this.arm.R.sh.rotation.x) - 1.2) * 0.05;
    this.mantle.position.y = 0.232 + lift; this.mantle.scale.setScalar(1 + lift * 0.8);
    this.satVel += (-this.satSwing * 60 - this.satVel * 5 + az * 0.5 + Math.cos(ph) * m * 8) * dt; this.satSwing = clamp(this.satSwing + this.satVel * dt, -0.6, 0.6);
    this.satchel.rotation.set(this.satSwing * 0.5, 0, -0.08 - Math.abs(this.satSwing) * 0.2 - s.velY * 0.01 * w.air);

    // ---- world-space chains
    this.root.updateMatrixWorld(true);
    const floorY = s.floorY ?? -1e9;
    const wn = this.wind.set(3 + Math.sin(t * 0.7) * 2 + noise2(t * 0.9, 1.3) * 3, Math.sin(t * 1.9) * 1.2, 1.5 + noise2(2.1, t * 0.8) * 2.5).multiplyScalar(s.windScale ?? 1);
    const body = this.chest.getWorldPosition(_v3); body.y -= 0.02;
    this.tails.forEach((c, i) => {
      const a = this.scarfAnchor[i].getWorldPosition(_v2);
      c.step(Math.min(dt, 0.033), a, 6.5, 0.965, wn, floorY, body, 0.23);
      this._ribbon(c, this.tailMesh[i], body, 0.075 - i * 0.012);
    });
    const pa = this.ponyAnchor.getWorldPosition(_v2);
    const headW = this.head.getWorldPosition(_v3); headW.y += 0.16;
    this.pony.step(Math.min(dt, 0.033), pa, 14, 0.93, wn.multiplyScalar(0.4), floorY, headW, 0.21);
    this._tubeUpdate(this.pony, this.ponyMesh, this.ponyR);
  }

  _tubeUpdate(chain, meshObj, radii) {
    const pos = meshObj.geometry.attributes.position, nor = meshObj.geometry.attributes.normal, n = chain.n, p = chain.p, rad = 8;
    const ref = _v3.set(1, 0, 0).applyQuaternion(this.root.quaternion);
    for (let i = 0; i < n; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)];
      const tng = _v.copy(b).sub(a).normalize();
      const s1 = _v2.crossVectors(tng, ref).normalize(), s2 = _w.crossVectors(tng, s1).normalize();
      for (let j = 0; j < rad; j++) {
        const an = (j / rad) * TAU, cx = Math.cos(an), sn = Math.sin(an), r = radii[i];
        const nx = s1.x * cx + s2.x * sn, ny = s1.y * cx + s2.y * sn, nz = s1.z * cx + s2.z * sn;
        pos.setXYZ(i * rad + j, p[i].x + nx * r, p[i].y + ny * r, p[i].z + nz * r);
        nor.setXYZ(i * rad + j, nx, ny, nz);
      }
    }
    pos.needsUpdate = true; nor.needsUpdate = true;
  }

  _ribbon(chain, meshObj, body, halfW) {
    const pos = meshObj.geometry.attributes.position, nor = meshObj.geometry.attributes.normal, n = chain.n, p = chain.p;
    for (let i = 0; i < n; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)];
      _v.copy(b).sub(a).normalize();
      _v2.copy(p[i]).sub(body); _v2.y *= 0.2; _v2.normalize();
      const side = _v3.crossVectors(_v, _v2).normalize().multiplyScalar(halfW * (1 - 0.25 * i / n));
      const nn = _v2.crossVectors(side, _v).normalize();
      pos.setXYZ(i * 2, p[i].x - side.x, p[i].y - side.y, p[i].z - side.z);
      pos.setXYZ(i * 2 + 1, p[i].x + side.x, p[i].y + side.y, p[i].z + side.z);
      nor.setXYZ(i * 2, nn.x, nn.y, nn.z); nor.setXYZ(i * 2 + 1, nn.x, nn.y, nn.z);
    }
    pos.needsUpdate = true; nor.needsUpdate = true;
  }
}

let _glow = null;
export function makeGlowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _glow = new THREE.CanvasTexture(c); _glow.colorSpace = THREE.SRGBColorSpace;
  return _glow;
}
