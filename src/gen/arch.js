// Architecture kit: weathered fairy-tale masonry, towers, arches, columns, stairs,
// bridges, statues, banners, stained glass and ironwork. Every piece is added to a
// Stage (visible batches + collision) through a placement matrix.
import * as THREE from 'three';
import { RNG, lerp, clamp, smooth, TAU, mat4, merge, uvBox, ensureColor, paint, tint, setAttr, xform, noise3, fbm3 } from '../core/util.js';
import { M, variant, enhance, depthFor } from '../gfx/materials.js';
import { box, lathe, tube, plank, rock, sag, Cards } from './geo.js';
import { SURF } from '../systems/physics.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _m = new THREE.Matrix4();
const flute = (n, amp) => (t, a) => 1 + amp * Math.cos(a * n);
const mul = (m, p, r, s) => (m ? m.clone().multiply(mat4(p, r, s)) : mat4(p, r, s));
export const place = mul;

/** Slight per-block value variation so masonry doesn't look uniform. */
function shade(g, k) { return tint(g, new THREE.Color(k, k, k * 0.98)); }

/** Roughens a box-ish geometry so edges look worn. */
function weather(g, amt = 0.03, f = 1.3, seed = 0) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = fbm3(x * f + seed, y * f + seed * 0.7, z * f - seed, 2);
    p.setXYZ(i, x + n * amt, y + n * amt * 0.6, z + noise3(z * f, x * f + seed, y * f) * amt);
  }
  g.computeVertexNormals();
  return g;
}

/** Straight wall. Local: x along the wall (centred), y up from 0, z thickness (centred). */
export function wall(S, m, o = {}) {
  const { w = 6, h = 4, t = 1, mat = M.bricks, solid = true, crenel = false, ruin = 0, uv = 1 / 3.2, cap = true, cast = true } = o;
  const rng = new RNG(ruin || 7);
  const bodyH = ruin ? h * rng.range(0.45, 0.6) : h;
  const g = uvBox(new THREE.BoxGeometry(w, bodyH, t, Math.max(1, Math.round(w / 1.5)), Math.max(1, Math.round(bodyH / 1.5)), 1), uv);
  ensureColor(g);
  // darken toward the base (damp, grime)
  paint(g, (p) => { const k = 0.72 + 0.28 * smooth(-bodyH / 2, -bodyH / 2 + 1.6, p.y); return [k, k, k]; });
  S.add(mat, g, mul(m, [0, bodyH / 2, 0]), { cast });
  if (solid) S.solid(new THREE.BoxGeometry(w, ruin ? h * 0.8 : h + (crenel ? 0.9 : 0), t), mul(m, [0, (ruin ? h * 0.8 : h + (crenel ? 0.9 : 0)) / 2, 0]));
  if (ruin) {
    // broken upper courses: stacked blocks of irregular height
    const bw = 0.9;
    const n = Math.ceil(w / bw);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * (w / n);
      const top = bodyH + (h - bodyH) * clamp(0.5 + 0.9 * fbm3(i * 0.37 + ruin, ruin * 1.3, 0.5, 2) + (o.slope || 0) * (x / w), 0, 1);
      let y = bodyH;
      let row = 0;
      while (y < top - 0.2) {
        const bh = rng.range(0.38, 0.5), ww = (w / n) * rng.range(0.92, 1.0);
        const b = shade(weather(box(ww, bh, t * rng.range(0.94, 1.02), 0.05), 0.02, 1.5, i + row), rng.range(0.78, 1.05));
        S.add(M.stoneBlock, b, mul(m, [x + (row % 2 ? 0.18 : 0), y + bh / 2, rng.range(-0.03, 0.03)], [0, rng.range(-0.03, 0.03), 0]));
        y += bh; row++;
      }
    }
  } else if (cap) {
    const c = shade(box(w + 0.16, 0.26, t + 0.22, 0.05), 0.95);
    S.add(M.stoneBlock, c, mul(m, [0, h + 0.1, 0]));
  }
  if (crenel && !ruin) {
    const n = Math.max(2, Math.round(w / 1.5));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * (w / n);
      const b = shade(weather(box((w / n) * 0.56, 0.85, t * 0.5, 0.06), 0.015, 2, i), rng.range(0.85, 1.05));
      S.add(M.stoneBlock, b, mul(m, [x, h + 0.62, t * 0.27 * (o.crenelSide || 1)]));
    }
  }
}

/** Arch outline points (local XY). pointed = gothic two-centre arch. */
export function archPts(aw, ah, pointed = true, n = 14) {
  const pts = [], hw = aw / 2;
  const spring = pointed ? ah - aw * 0.78 : ah - hw;
  if (pointed) {
    const R = aw * 0.92, cx = hw - R; // right arc centred left of centre
    const a0 = 0, a1 = Math.acos(clamp(-cx / R, -1, 1));
    for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); pts.push([cx + Math.cos(a) * R, spring + Math.sin(a) * R * ((ah - spring) / (Math.sin(a1) * R))]); }
    for (let i = n - 1; i >= 0; i--) pts.push([-pts[i][0], pts[i][1]]);
  } else {
    for (let i = 0; i <= n * 2; i++) { const a = (i / (n * 2)) * Math.PI; pts.push([Math.cos(a) * hw, spring + Math.sin(a) * hw]); }
  }
  return { pts, spring };
}

/** Wall pierced by an arched opening, with carved voussoirs. Opening centred at local x = o.ax. */
export function archWall(S, m, o = {}) {
  const { w = 8, h = 7, t = 1.2, aw = 3, ah = 4.5, ax = 0, pointed = true, mat = M.bricks, trim = M.carved, solid = true, uv = 1 / 3.2, sill = 0, crenel = false, voussoirs = true } = o;
  const { pts, spring } = archPts(aw, ah, pointed);
  const sh = new THREE.Shape();
  if (sill > 0.001) {
    sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h); sh.lineTo(-w / 2, h); sh.lineTo(-w / 2, 0);
    const hole = new THREE.Path();
    hole.moveTo(ax + aw / 2, sill);
    for (const [x, y] of pts) hole.lineTo(ax + x, y + sill);
    hole.lineTo(ax - aw / 2, sill); hole.lineTo(ax + aw / 2, sill);
    sh.holes.push(hole);
  } else { // a doorway reaching the ground: one outline, so no threshold sliver is left across the opening
    sh.moveTo(-w / 2, 0); sh.lineTo(ax - aw / 2, 0);
    for (let i = pts.length - 1; i >= 0; i--) sh.lineTo(ax + pts[i][0], Math.max(0, pts[i][1]));
    sh.lineTo(ax + aw / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h); sh.lineTo(-w / 2, h); sh.lineTo(-w / 2, 0);
  }
  let g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -t / 2);
  g = uvBox(g, uv); ensureColor(g);
  paint(g, (p) => { const k = 0.72 + 0.28 * smooth(0, 1.6, p.y); return [k, k, k]; });
  S.add(mat, g, m);
  if (solid) {
    const lw = ax - aw / 2 + w / 2, rw = w / 2 - ax - aw / 2;
    if (lw > 0.05) S.solid(new THREE.BoxGeometry(lw, h, t), mul(m, [-w / 2 + lw / 2, h / 2, 0]));
    if (rw > 0.05) S.solid(new THREE.BoxGeometry(rw, h, t), mul(m, [w / 2 - rw / 2, h / 2, 0]));
    S.solid(new THREE.BoxGeometry(aw, h - ah - sill + 0.5, t), mul(m, [ax, (ah + sill - 0.5 + h) / 2, 0]));
    if (sill > 0) S.solid(new THREE.BoxGeometry(aw, sill, t), mul(m, [ax, sill / 2, 0]));
  }
  if (voussoirs) {
    const rng = new RNG(Math.round(w * 13 + aw * 7));
    const step = Math.max(1, Math.round(pts.length / Math.max(9, Math.round(aw * 3.2))));
    for (let i = 0; i < pts.length - 1; i += step) {
      const j = Math.min(pts.length - 1, i + step);
      const [x0, y0] = pts[i], [x1, y1] = pts[j];
      const len = Math.hypot(x1 - x0, y1 - y0) * 1.04, a = Math.atan2(y1 - y0, x1 - x0);
      const b = shade(box(len, 0.34, t + 0.14, 0.04), rng.range(0.85, 1.06));
      const nx = -(y1 - y0), ny = x1 - x0, nl = Math.hypot(nx, ny) || 1, out = -0.15;
      S.add(trim, b, mul(m, [ax + (x0 + x1) / 2 + (nx / nl) * out, sill + (y0 + y1) / 2 + (ny / nl) * out, 0], [0, 0, a]));
    }
    // jambs
    for (const sx of [-1, 1]) {
      const nb = Math.max(1, Math.round((spring) / 0.62));
      for (let k = 0; k < nb; k++) {
        const b = shade(box(0.36, spring / nb - 0.02, t + 0.14, 0.04), rng.range(0.85, 1.06));
        S.add(trim, b, mul(m, [ax + sx * (aw / 2 + 0.16), sill + (k + 0.5) * (spring / nb), 0]));
      }
    }
    if (sill > 0) S.add(trim, shade(box(aw + 0.9, 0.22, t + 0.3, 0.05), 0.95), mul(m, [ax, sill - 0.1, 0]));
  }
  if (crenel) wall(S, mul(m, [0, h, 0]), { w, h: 0.001, t, crenel: true, solid: false, cap: true, mat });
  return { spring };
}

/** Classical / gothic column with base, fluted shaft and capital. */
export function column(S, m, o = {}) {
  const { h = 6, r = 0.42, mat = M.carved, solid = true, broken = 0, flutes = 10 } = o;
  const hh = broken ? h * broken : h;
  const parts = [];
  parts.push(xform(box(r * 3.0, 0.28, r * 3.0, 0.05), { p: [0, 0.14, 0] }));
  parts.push(lathe([[r * 1.42, 0.28], [r * 1.46, 0.36], [r * 1.25, 0.46], [r * 1.3, 0.54], [r * 1.08, 0.66], [r * 1.0, 0.72]], 20));
  const shaft = tube([V(0, 0.72, 0), V(0, hh * 0.5, 0), V(0, hh - (broken ? 0 : 0.7), 0)], (t) => r * (1 - 0.1 * t), { radial: flutes * 2, lobes: flute(flutes, 0.05), seg: 6, uRep: 3, vScale: 0.3, capEnd: !!broken });
  parts.push(shaft);
  if (!broken) {
    parts.push(lathe([[r * 0.9, h - 0.72], [r * 0.98, h - 0.66], [r * 0.9, h - 0.6], [r * 1.0, h - 0.5], [r * 1.42, h - 0.3], [r * 1.5, h - 0.24], [r * 1.38, h - 0.2]], 20));
    parts.push(xform(box(r * 3.2, 0.2, r * 3.2, 0.04), { p: [0, h - 0.1, 0] }));
  }
  const g = merge(parts);
  paint(g, (p) => { const k = 0.7 + 0.3 * smooth(0, 1.5, p.y); return [k, k, k]; });
  S.add(mat, g, m);
  if (solid) S.solid(new THREE.CylinderGeometry(r * 1.1, r * 1.3, hh, 8), mul(m, [0, hh / 2, 0]));
}

/** Staircase rising along +x. Collision is a smooth ramp. */
export function stairs(S, m, o = {}) {
  const { w = 3, n = 8, rise = 0.25, run = 0.42, mat = M.stoneBlock, solid = true, sides = false, seed = 1 } = o;
  const rng = new RNG(seed);
  for (let i = 0; i < n; i++) {
    const b = shade(weather(box(run + 0.06, rise * (i + 1), w, 0.035), 0.012, 2, i + seed), rng.range(0.86, 1.04));
    S.add(mat, b, mul(m, [(i + 0.5) * run, rise * (i + 1) / 2, 0]));
  }
  if (solid) {
    const len = Math.hypot(n * run, n * rise), a = Math.atan2(n * rise, n * run);
    S.solid(new THREE.BoxGeometry(len, 0.4, w), mul(m, [n * run / 2 + Math.sin(a) * 0.2, n * rise / 2 - Math.cos(a) * 0.2 + rise * 0.45, 0], [0, 0, a]));
    S.solid(new THREE.BoxGeometry(0.3, n * rise, w), mul(m, [n * run - 0.15, n * rise / 2, 0]));
  }
  if (sides) for (const sz of [-1, 1]) {
    const len = Math.hypot(n * run, n * rise), a = Math.atan2(n * rise, n * run);
    S.add(M.stoneBlock, shade(box(len + 0.4, 0.5, 0.34, 0.06), 0.9), mul(m, [n * run / 2, n * rise / 2 + 0.3, sz * (w / 2 + 0.12)], [0, 0, a]));
  }
}

/** Curved "witch-hat" roof geometry (shingles). */
export function coneRoof(r, h, o = {}) {
  const { flare = 0.18, segs = 24 } = o;
  const prof = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push([r * (1 + flare) * Math.pow(1 - t, 1.35) + 0.02, h * t - 0.1 * (1 - t)]); }
  const g = lathe(prof, segs, { uRep: Math.max(3, Math.round(r * 2.2)), vRep: Math.max(2, Math.round(h * 0.55)) });
  paint(g, (p) => { const k = 0.75 + 0.3 * (p.y / h); return [k, k, k]; });
  return g;
}

/** Round tower. Local origin at the base centre. */
export function tower(S, m, o = {}) {
  const { r = 3, h = 14, mat = M.bricks, roof = 6, crenel = true, solid = true, roofMat = M.shingles, windows = 3, seed = 1, band = true, broken = false } = o;
  const rng = new RNG(seed * 31 + 5);
  const circ = TAU * r;
  const g = new THREE.CylinderGeometry(r * 0.96, r * 1.06, h, 28, Math.max(2, Math.round(h / 2)), true);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.round(circ / 3.2), uv.getY(i) * h / 3.2);
  ensureColor(g);
  paint(g, (p) => { const k = 0.7 + 0.3 * smooth(-h / 2, -h / 2 + 2.5, p.y); return [k, k, k]; });
  S.add(mat, g, mul(m, [0, h / 2, 0]));
  if (solid) S.solid(new THREE.CylinderGeometry(r, r * 1.06, h, 14), mul(m, [0, h / 2, 0]));
  if (!roof) { const cap = new THREE.CylinderGeometry(r * 0.97, r * 0.97, 0.3, 24); const cu = cap.attributes.uv, cp = cap.attributes.position; for (let i = 0; i < cu.count; i++) cu.setXY(i, cp.getX(i) / 3, cp.getZ(i) / 3); S.add(M.flagstone, ensureColor(cap), mul(m, [0, h - 0.14, 0])); }
  if (band) {
    S.add(M.stoneBlock, lathe([[r * 0.97, h - 0.9], [r * 1.14, h - 0.55], [r * 1.16, h - 0.1], [r * 1.1, h], [r * 0.9, h]], 28, { uRep: 6 }), m);
    S.add(M.stoneBlock, lathe([[r * 1.07, 0], [r * 1.14, 0.3], [r * 1.12, 0.9], [r * 1.05, 1.0]], 28, { uRep: 6 }), m);
  }
  if (crenel && !roof) {
    const n = Math.round(circ / 1.5);
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; S.add(M.stoneBlock, shade(box(0.8, 0.9, 0.5, 0.06), rng.range(0.85, 1.05)), mul(m, [Math.cos(a) * r * 1.02, h + 0.45, Math.sin(a) * r * 1.02], [0, -a + Math.PI / 2, 0])); }
  }
  if (roof) {
    S.add(roofMat, coneRoof(r * 1.12, roof), mul(m, [0, h, 0]), {});
    S.add(M.gold, lathe([[0.1, 0], [0.16, 0.12], [0.07, 0.3], [0.12, 0.45], [0.03, 0.9], [0.0, 1.05]], 10), mul(m, [0, h + roof - 0.15, 0]));
  }
  // narrow lancet windows (dark inset + stone frame)
  for (let i = 0; i < windows; i++) {
    const a = (o.winAngle ?? 1.2) + i * (o.winStep ?? 0.9) + rng.range(-0.1, 0.1), y = h * (0.42 + 0.16 * i) + rng.range(-0.4, 0.4);
    const wm = mul(m, [Math.sin(a) * r * 0.985, y, Math.cos(a) * r * 0.985], [0, a, 0]);
    lancet(S, wm, { w: 0.6, h: 1.7, glow: o.winGlow });
  }
}

/** Small arched window niche (dark, optionally warm lit). */
export function lancet(S, m, o = {}) {
  const { w = 0.6, h = 1.7, glow = 0 } = o;
  const { pts } = archPts(w, h, true, 6);
  const sh = new THREE.Shape(); sh.moveTo(w / 2, 0); for (const [x, y] of pts) sh.lineTo(x, y); sh.lineTo(-w / 2, 0);
  const g = new THREE.ShapeGeometry(sh); ensureColor(g);
  if (glow) { paint(g, (p) => [1.0, 0.62 + 0.2 * (p.y / h), 0.25]); setAttr(g, 'aGlow', glow); S.add(M.emissive, g, mul(m, [0, 0, 0.03]), { cast: false }); }
  else { paint(g, () => [0.02, 0.02, 0.03]); S.add(M.dark, g, mul(m, [0, 0, 0.03]), { cast: false }); }
  const fr = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    fr.push(xform(box(Math.hypot(x1 - x0, y1 - y0) + 0.05, 0.12, 0.2, 0.03), { p: [(x0 + x1) / 2, (y0 + y1) / 2, 0.06], r: [0, 0, Math.atan2(y1 - y0, x1 - x0)] }));
  }
  fr.push(xform(box(w + 0.3, 0.14, 0.3, 0.03), { p: [0, -0.05, 0.08] }));
  S.add(M.stoneBlock, merge(fr), m);
}

const glassCache = new Map();
/** Stained glass material (Canvas2D painted, self-illuminated by the "sun" behind it). */
export function stainedGlass(seed = 1, hues = [205, 45, 350, 150, 280]) {
  if (glassCache.has(seed)) return glassCache.get(seed);
  const c = document.createElement('canvas'); c.width = 256; c.height = 512;
  const x = c.getContext('2d'), rng = new RNG(seed * 97 + 11);
  x.fillStyle = '#14100c'; x.fillRect(0, 0, 256, 512);
  const cell = (px, py, w, h, hue, l) => { x.fillStyle = `hsl(${hue} ${rng.range(60, 85)}% ${l}%)`; x.fillRect(px + 2, py + 2, w - 4, h - 4); };
  // border of small panes
  for (let i = 0; i < 16; i++) { cell(0, i * 32, 28, 32, hues[i % 2 ? 1 : 0], rng.range(40, 60)); cell(228, i * 32, 28, 32, hues[i % 2 ? 0 : 1], rng.range(40, 60)); }
  // diamond lattice field
  for (let j = -1; j < 18; j++) for (let i = 0; i < 6; i++) {
    const px = 28 + i * 34 + (j % 2 ? 17 : 0), py = j * 30;
    x.save(); x.translate(px + 17, py + 30); x.beginPath(); x.moveTo(0, -28); x.lineTo(15, 0); x.lineTo(0, 28); x.lineTo(-15, 0); x.closePath();
    const d = Math.hypot(px + 17 - 128, py + 30 - 200) / 200;
    x.fillStyle = `hsl(${hues[rng.int(0, hues.length - 1)] + rng.range(-12, 12)} ${rng.range(55, 85)}% ${rng.range(38, 62) * (1.15 - d * 0.35)}%)`; x.fill(); x.restore();
  }
  // central emblem: radiant star / crescent
  const g = x.createRadialGradient(128, 200, 4, 128, 200, 86);
  g.addColorStop(0, 'rgba(255,248,210,1)'); g.addColorStop(0.35, `hsla(${hues[1]},90%,62%,0.95)`); g.addColorStop(1, `hsla(${hues[1]},90%,50%,0)`);
  x.fillStyle = g; x.beginPath(); x.arc(128, 200, 86, 0, TAU); x.fill();
  x.fillStyle = '#fff6d0'; x.beginPath();
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, r = i % 2 ? 22 : 58; x.lineTo(128 + Math.sin(a) * r, 200 - Math.cos(a) * r); }
  x.closePath(); x.fill();
  // leading
  x.strokeStyle = '#0c0a08'; x.lineWidth = 5; x.strokeRect(28, 0, 200, 512); x.beginPath(); x.arc(128, 200, 62, 0, TAU); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 2.3, roughness: 0.25, side: THREE.DoubleSide });
  enhance(mat, {});
  glassCache.set(seed, mat);
  return mat;
}

/** Tall gothic window: carved frame + stained glass. Returns the glass centre for light shafts. */
export function gothicWindow(S, m, o = {}) {
  const { w = 2.2, h = 5, seed = 1, t = 1.3, hues } = o;
  const { pts } = archPts(w, h, true, 10);
  const sh = new THREE.Shape(); sh.moveTo(w / 2, 0); for (const [x, y] of pts) sh.lineTo(x, y); sh.lineTo(-w / 2, 0);
  const g = new THREE.ShapeGeometry(sh, 8);
  const uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h);
  const mesh = new THREE.Mesh(g, stainedGlass(seed, hues)); mesh.applyMatrix4(mul(m, [0, 0, -t * 0.15]));
  S.group.add(mesh);
  // tracery: central mullion + cross bar
  const tr = [xform(box(0.09, h * 0.8, 0.14, 0.02), { p: [0, h * 0.4, 0] }), xform(box(w, 0.09, 0.14, 0.02), { p: [0, h * 0.58, 0] })];
  S.add(M.iron, merge(tr), mul(m, [0, 0, -t * 0.12]));
  return mesh;
}

/** Hanging banner with a painted emblem; sways in the wind. Hangs down from local origin. */
export function banner(S, m, o = {}) {
  const { w = 1.4, h = 4, color = [0.55, 0.06, 0.08], trim = [0.95, 0.72, 0.25], emblem = 'sun', tail = 0.5, rod = true } = o;
  const nx = 6, ny = 14, pos = [], nor = [], uv = [], col = [], wind = [], idx = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const u = i / nx, v = j / ny, x = (u - 0.5) * w;
    const yEnd = h - tail * Math.abs(u - 0.5) * 2 * -1 - tail; // swallow-tail: centre shorter
    const y = -v * (h - tail * (1 - Math.abs(u - 0.5) * 2));
    pos.push(x, y, Math.sin(u * 9 + v * 4) * 0.03 * v); nor.push(0, 0, 1); uv.push(u * w * 2.2, v * h * 2.2);
    // paint: border trim, emblem disc
    const bx = Math.min(u, 1 - u) * w, ex = (u - 0.5) * w, ey = v * h - h * 0.34, d = Math.hypot(ex, ey);
    let c = color;
    if (bx < 0.1 || v < 0.04) c = trim;
    if (emblem === 'sun') { const a = Math.atan2(ey, ex); const rr = w * (0.2 + 0.07 * Math.cos(a * 8)); if (d < rr) c = trim; if (d < w * 0.1) c = color; }
    else if (emblem === 'moon') { if (d < w * 0.26 && Math.hypot(ex - w * 0.1, ey + w * 0.04) > w * 0.21) c = trim; }
    else if (emblem === 'tree') { if ((Math.abs(ex) < w * 0.035 && ey > -w * 0.05 && ey < w * 0.38) || Math.hypot(ex, ey + w * 0.12) < w * 0.22) c = trim; }
    const k = 0.82 + 0.18 * Math.sin(u * 14 + v * 3);
    col.push(c[0] * k, c[1] * k, c[2] * k); wind.push(v * v * 0.5);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aWind', new THREE.Float32BufferAttribute(wind, 1)); g.setIndex(idx);
  S.add(M.cloth, g, m);
  if (rod) {
    S.add(M.woodDark, xform(new THREE.CylinderGeometry(0.045, 0.045, w + 0.4, 8), { r: [0, 0, Math.PI / 2] }), mul(m, [0, 0.03, 0]));
    for (const sx of [-1, 1]) S.add(M.gold, new THREE.SphereGeometry(0.08, 8, 6), mul(m, [sx * (w / 2 + 0.2), 0.03, 0]));
  }
}

/** Weathered guardian statue: a robed, hooded figure resting both hands on a staff. */
export function statue(S, m, o = {}) {
  const { h = 3.2, mat = M.carved, plinth = 0.8, seed = 1, orb = false } = o;
  const k = h / 3.2, parts = [];
  parts.push(xform(box(1.5, plinth, 1.5, 0.06), { p: [0, plinth / 2, 0] }));
  parts.push(xform(box(1.7, 0.2, 1.7, 0.05), { p: [0, 0.1, 0] }));
  parts.push(xform(box(1.62, 0.16, 1.62, 0.05), { p: [0, plinth, 0] }));
  const y0 = plinth + 0.08;
  // robe with heavy folds
  parts.push(xform(tube([V(0, 0, 0), V(0, 0.9 * k, 0), V(0, 1.75 * k, 0.02)], (t) => lerp(0.56, 0.3, Math.pow(t, 0.8)) * k, { radial: 22, lobes: flute(9, 0.09), seg: 8, uRep: 2, vScale: 0.5 }), { p: [0, y0, 0] }));
  // shoulders / cowl
  parts.push(xform(lathe([[0.3, 0], [0.42, 0.12], [0.4, 0.3], [0.24, 0.46], [0.14, 0.5]], 16), { p: [0, y0 + 1.62 * k, 0], s: [k, k, k * 0.78] }));
  // hooded head
  parts.push(xform(new THREE.SphereGeometry(0.2, 14, 10), { p: [0, y0 + 2.28 * k, 0.03 * k], s: [k * 0.92, k * 1.05, k * 0.95] }));
  parts.push(xform(lathe([[0.26, -0.26], [0.3, -0.05], [0.26, 0.14], [0.14, 0.27], [0.02, 0.3]], 14, { phi: Math.PI * 1.45, phiStart: Math.PI * 0.275 + Math.PI }), { p: [0, y0 + 2.3 * k, -0.02], s: k }));
  // arms meeting on the staff
  for (const sx of [-1, 1]) parts.push(tube([V(0.36 * sx * k, y0 + 1.82 * k, 0), V(0.42 * sx * k, y0 + 1.45 * k, 0.18 * k), V(0.1 * sx * k, y0 + 1.28 * k, 0.42 * k)], (t) => (0.13 - 0.03 * t) * k, { radial: 8, seg: 6 }));
  parts.push(xform(new THREE.CylinderGeometry(0.045 * k, 0.055 * k, 2.3 * k, 8), { p: [0, y0 + 1.15 * k, 0.46 * k] }));
  const g = merge(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  g.computeVertexNormals();
  paint(g, (p) => { const q = 0.66 + 0.34 * smooth(0, h, p.y); return [q, q, q]; });
  S.add(mat, g, m);
  S.solid(new THREE.BoxGeometry(1.5, plinth + h * 0.9, 1.5), mul(m, [0, (plinth + h * 0.9) / 2, 0]));
  return { top: V(0, y0 + 2.3 * k + 0.05, 0.46 * k).applyMatrix4(m || new THREE.Matrix4()) };
}

/** Ancient lantern on a carved post. Returns { pos, glow (Mesh), src (light source), lit(v) }. */
export function lanternPost(S, m, o = {}) {
  const { h = 2.3, color = 0xffc46a, lit = 1, intensity = 7, dist = 9, hang = false, iron = false } = o;
  const post = iron ? M.iron : M.carved;
  if (!hang) {
    S.add(M.stoneBlock, merge([xform(box(0.62, 0.3, 0.62, 0.05), { p: [0, 0.15, 0] }), xform(box(0.46, 0.2, 0.46, 0.04), { p: [0, 0.4, 0] })]), m);
    S.add(post, tube([V(0, 0.5, 0), V(0.02, h * 0.6, 0), V(0, h - 0.34, 0)], (t) => 0.11 - 0.035 * t, { radial: 8, seg: 5, lobes: flute(4, 0.08) }), m);
    S.solid(new THREE.CylinderGeometry(0.2, 0.3, h, 6), mul(m, [0, h / 2, 0]));
  } else {
    S.add(M.iron, new THREE.CylinderGeometry(0.015, 0.015, o.chain || 1.2, 5), mul(m, [0, h + 0.5 + (o.chain || 1.2) / 2, 0]));
  }
  // cage
  const cage = [lathe([[0.05, -0.36], [0.24, -0.3], [0.27, -0.24], [0.2, -0.2]], 8), lathe([[0.2, 0.2], [0.3, 0.24], [0.2, 0.42], [0.05, 0.52], [0.03, 0.62]], 8)];
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4; cage.push(xform(box(0.035, 0.46, 0.035, 0.008), { p: [Math.cos(a) * 0.21, 0, Math.sin(a) * 0.21] })); }
  S.add(M.bronze, merge(cage), mul(m, [0, h, 0]));
  const gm = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: 0, roughness: 0.4 });
  enhance(gm, {});
  const glow = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 1), gm);
  glow.applyMatrix4(mul(m, [0, h, 0])); glow.scale.set(0.9, 1.3, 0.9);
  S.group.add(glow);
  const p = V(0, h, 0).applyMatrix4(m);
  const src = S.light(p.x, p.y, p.z, color, intensity, dist, 0.06);
  const api = { pos: p, glow, src, value: lit, target: lit, lit(v) { this.target = v; } };
  src.on = lit; gm.emissiveIntensity = 5 * lit;
  S.updaters.push((dt, t) => { api.value += (api.target - api.value) * Math.min(1, dt * 3); src.on = api.value; gm.emissiveIntensity = api.value * (4.6 + Math.sin(t * 7 + p.x) * 0.5); });
  return api;
}

/** Plank bridge between two points with posts and sagging rope rails. */
export function plankBridge(S, a, b, o = {}) {
  const { w = 1.9, drop = 0.35, rail = true, seed = 1, railH = 1.0, gap = 0.03 } = o;
  const rng = new RNG(seed), len = a.distanceTo(b), n = Math.round(len / 0.42);
  const dir = b.clone().sub(a), yaw = Math.atan2(dir.x, dir.z), flat = Math.hypot(dir.x, dir.z);
  const at = (t) => { const p = a.clone().lerp(b, t); p.y -= Math.sin(t * Math.PI) * drop; return p; };
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, p0 = at(t0), p1 = at(t1), c = p0.clone().lerp(p1, 0.5);
    const pitch = -Math.atan2(p1.y - p0.y, flat / n);
    const pl = plank(w * rng.range(0.95, 1.04), len / n - gap, 0.09, rng.int(0, 3));
    xform(pl, { r: [0, Math.PI / 2, 0] });
    const k = rng.range(0.78, 1.05); tint(pl, new THREE.Color(k, k * 0.97, k * 0.92));
    const mm = mat4([c.x, c.y, c.z], [pitch + rng.range(-0.02, 0.02), yaw, rng.range(-0.025, 0.025)]);
    S.add(M.wood, pl, mm);
    S.solid(new THREE.BoxGeometry(w, 0.12, len / n + 0.02), mm, SURF.wood);
  }
  // stringers
  for (const sx of [-1, 1]) {
    const pts = []; for (let i = 0; i <= 10; i++) { const p = at(i / 10); p.x += Math.cos(yaw) * sx * w * 0.36; p.z -= Math.sin(yaw) * sx * w * 0.36; p.y -= 0.1; pts.push(p); }
    S.add(M.woodDark, tube(pts, 0.07, { radial: 6, seg: 12, vScale: 0.4 }), null);
  }
  if (rail) for (const sx of [-1, 1]) {
    const off = V(Math.cos(yaw) * sx * (w / 2 - 0.04), 0, -Math.sin(yaw) * sx * (w / 2 - 0.04));
    const np = Math.max(2, Math.round(len / 2.6)), tops = [];
    for (let i = 0; i <= np; i++) {
      const p = at(i / np).add(off);
      S.add(M.woodDark, tube([V(p.x, p.y - 0.3, p.z), V(p.x + rng.range(-0.03, 0.03), p.y + railH * 0.5, p.z), V(p.x + rng.range(-0.04, 0.04), p.y + railH + 0.08, p.z)], (t) => 0.06 - 0.012 * t, { radial: 6, seg: 3, capEnd: true }), null);
      tops.push(V(p.x, p.y + railH, p.z));
    }
    for (let i = 0; i < np; i++) {
      S.add(M.rope, tube(sag(tops[i], tops[i + 1], 0.16, 8), 0.022, { radial: 5, seg: 8, vScale: 4 }), null, { cast: false });
      S.add(M.rope, tube(sag(tops[i].clone().setY(tops[i].y - 0.45), tops[i + 1].clone().setY(tops[i + 1].y - 0.45), 0.12, 6), 0.016, { radial: 4, seg: 6, vScale: 4 }), null, { cast: false });
    }
    // invisible rail so the hero can't step off sideways by accident
    S.solid(new THREE.BoxGeometry(0.08, railH + 0.6, len), mat4([(a.x + b.x) / 2 + off.x * 1.08, (a.y + b.y) / 2 + railH * 0.5, (a.z + b.z) / 2 + off.z * 1.08], [-Math.atan2(b.y - a.y, flat), yaw, 0]));
  }
}

/** Heavy timber door leaf with iron bands (geometry list by material, origin at hinge-bottom). */
export function doorLeaf(w, h, o = {}) {
  const parts = [], n = Math.max(2, Math.round(w / 0.36));
  for (let i = 0; i < n; i++) { const p = plank(h, w / n - 0.012, 0.14, i); xform(p, { r: [Math.PI / 2, 0, 0], p: [(i + 0.5) * (w / n), h / 2, 0] }); const k = 0.7 + 0.25 * ((i * 7) % 3) / 2; tint(p, new THREE.Color(k, k * 0.95, k * 0.9)); parts.push(p); }
  const iron = [];
  for (const y of [h * 0.16, h * 0.5, h * 0.84]) iron.push(xform(box(w * 0.96, 0.12, 0.19, 0.02), { p: [w / 2, y, 0] }));
  for (let i = 0; i < 5; i++) for (const y of [h * 0.16, h * 0.5, h * 0.84]) iron.push(xform(new THREE.SphereGeometry(0.035, 6, 4), { p: [(i + 0.5) * w / 5, y, 0.1] }));
  if (o.ring) iron.push(xform(new THREE.TorusGeometry(0.13, 0.022, 6, 14), { p: [w * 0.8, h * 0.45, 0.13] }));
  return { wood: merge(parts), iron: merge(iron) };
}

/** Portcullis lattice geometry (origin bottom-centre). */
export function portcullis(w, h) {
  const parts = [], nx = Math.round(w / 0.42);
  for (let i = 0; i <= nx; i++) { const x = -w / 2 + (i / nx) * w; parts.push(xform(box(0.09, h, 0.09, 0.015), { p: [x, h / 2, 0] })); parts.push(xform(new THREE.ConeGeometry(0.07, 0.22, 4), { p: [x, -0.1, 0], r: [Math.PI, 0, 0] })); }
  for (let y = 0.35; y < h; y += 0.6) parts.push(xform(box(w, 0.07, 0.11, 0.015), { p: [0, y, 0] }));
  return merge(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
}

/** Decorative wrought-iron railing along +x with spear tips and scrolls. */
export function ironRail(S, m, len, h = 1.0, solid = true) {
  const parts = [xform(box(len, 0.05, 0.05, 0.01), { p: [len / 2, h, 0] }), xform(box(len, 0.05, 0.05, 0.01), { p: [len / 2, 0.14, 0] })];
  const n = Math.round(len / 0.3);
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * len, tall = i % 4 === 0;
    parts.push(xform(new THREE.CylinderGeometry(0.016, 0.016, h + (tall ? 0.22 : 0.06), 5), { p: [x, (h + (tall ? 0.22 : 0.06)) / 2, 0] }));
    parts.push(xform(new THREE.ConeGeometry(0.035, 0.12, 4), { p: [x, h + (tall ? 0.28 : 0.12), 0] }));
    if (i % 4 === 2) parts.push(xform(new THREE.TorusGeometry(0.11, 0.013, 5, 12), { p: [x, h * 0.55, 0] }));
  }
  S.add(M.iron, merge(parts.map((p) => (p.index ? p.toNonIndexed() : p))), m, { cast: false });
  if (solid) S.solid(new THREE.BoxGeometry(len, h + 0.8, 0.1), mul(m, [len / 2, (h + 0.8) / 2, 0]));
}

/** Scattered fallen masonry. */
export function rubble(S, seed, x, z, r, n, H, big = 0.55) {
  const rng = new RNG(seed);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU), d = r * Math.sqrt(rng.next()), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    const s = rng.range(0.25, big);
    const b = shade(weather(box(s * rng.range(1, 1.7), s * rng.range(0.6, 0.9), s * rng.range(0.8, 1.2), 0.05), 0.03, 2, i + seed), rng.range(0.75, 1.05));
    const mm = mat4([px, H(px, pz) + s * 0.22, pz], [rng.range(-0.3, 0.3), rng.range(0, TAU), rng.range(-0.25, 0.25)]);
    if (s > 0.42) S.both(M.stoneBlock, b, mm); else S.add(M.stoneBlock, b, mm);
  }
}

/** Flat floor slab (flagstones) with collision. Local origin at slab centre top. */
export function floor(S, m, w, d, o = {}) {
  const { mat = M.flagstone, t = 0.6, uv = 1 / 3, surf = SURF.stone, solid = true } = o;
  const g = uvBox(new THREE.BoxGeometry(w, t, d, Math.max(1, Math.round(w / 3)), 1, Math.max(1, Math.round(d / 3))), uv);
  ensureColor(g);
  if (o.shadeFn) paint(g, o.shadeFn);
  S.add(mat, g, mul(m, [0, -t / 2, 0]), { cast: o.cast !== false });
  if (solid) S.solid(new THREE.BoxGeometry(w, t, d), mul(m, [0, -t / 2, 0]), surf);
}

/** Chandelier / hanging brazier ring with candle flames. Returns light source. */
export function chandelier(S, m, o = {}) {
  const { r = 1.1, chain = 4, n = 8, color = 0xffb766 } = o;
  const parts = [xform(new THREE.TorusGeometry(r, 0.06, 6, 24), { r: [Math.PI / 2, 0, 0] }), xform(new THREE.TorusGeometry(r * 0.45, 0.04, 6, 16), { r: [Math.PI / 2, 0, 0], p: [0, 0.5, 0] })];
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; parts.push(xform(new THREE.CylinderGeometry(0.02, 0.02, Math.hypot(r * 0.55, 0.5), 4), { p: [Math.cos(a) * r * 0.72, 0.25, Math.sin(a) * r * 0.72], r: [0, -a, Math.atan2(r * 0.55, 0.5) ] })); }
  parts.push(xform(new THREE.CylinderGeometry(0.02, 0.02, chain, 4), { p: [0, 0.5 + chain / 2, 0] }));
  const flames = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
    parts.push(xform(new THREE.CylinderGeometry(0.035, 0.04, 0.22, 6), { p: [x, 0.14, z] }));
    const f = xform(new THREE.SphereGeometry(0.05, 6, 5), { p: [x, 0.32, z], s: [1, 1.9, 1] });
    ensureColor(f); paint(f, () => [1.0, 0.62, 0.22]); setAttr(f, 'aGlow', 1.6); flames.push(f);
  }
  S.add(M.bronze, merge(parts.map((p) => (p.index ? p.toNonIndexed() : p))), m);
  S.add(M.emissive, merge(flames.map((p) => (p.index ? p.toNonIndexed() : p))), m, { cast: false });
  const p = V(0, 0.2, 0).applyMatrix4(m);
  return S.light(p.x, p.y - 0.4, p.z, color, o.intensity ?? 14, o.dist ?? 15, 0.05);
}
