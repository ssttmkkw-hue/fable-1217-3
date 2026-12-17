// A Stage collects everything that makes up one environment: batched static scenery,
// instanced flora, collision geometry, light sources, interactables and per-frame updaters.
import * as THREE from 'three';
import { merge, ensureColor } from '../core/util.js';
import { ColliderSoup, SURF } from '../systems/physics.js';

const CELL = 34;

export class Stage {
  constructor(name, x0, x1) {
    this.name = name; this.x0 = x0; this.x1 = x1;
    this.group = new THREE.Group(); this.group.name = name;
    this.batches = new Map();
    this.soup = new ColliderSoup();
    this.sources = [];       // point-light sources managed by the world's light pool
    this.updaters = [];      // (dt, t, ctx) => void
    this.interactables = [];
    this.castables = [];
    this.climbs = [];
    this.narrow = [];        // balance zones
    this.checkpoints = [];
    this.wisps = [];
    this.dynamics = [];      // { object, geometry, surf }
    this.fields = [];
    this.sounds = [];        // positional ambience emitters { pos, type, radius }
    this.triggers = [];
    this.waters = [];        // { x0, x1, z0, z1, y, bed(x,z) }
    this.kill = null;        // (x, z) => y below which the hero is lost
    this.camKeys = [];       // camera rail keyframes
    this.camZones = [];
  }

  /** Adds static geometry to a batch (merged per material + spatial cell at finalize). */
  add(mat, geo, m = null, o = {}) {
    let g = geo;
    if (m) { g = geo.clone(); g.applyMatrix4(m); }
    let cell = o.cell;
    if (cell === undefined) {
      if (m) cell = Math.floor(m.elements[12] / CELL);
      else { g.computeBoundingBox(); cell = Math.floor((g.boundingBox.min.x + g.boundingBox.max.x) * 0.5 / CELL); }
    }
    const cast = o.cast !== false, receive = o.receive !== false;
    const key = `${mat.uuid}|${cell}|${cast ? 1 : 0}${receive ? 1 : 0}|${o.order || 0}`;
    let b = this.batches.get(key);
    if (!b) { b = { mat, geos: [], cast, receive, order: o.order || 0 }; this.batches.set(key, b); }
    b.geos.push(g);
    return g;
  }
  /** Collision-only geometry. */
  solid(geo, m = null, surf = SURF.stone) { this.soup.add(geo, m, surf); }
  /** Visible + solid. */
  both(mat, geo, m = null, surf = SURF.stone, o = {}) { const g = this.add(mat, geo, m, o); this.soup.add(g, null, surf); return g; }

  /** Instanced scatter. matrices: Matrix4[], colors?: Color[] */
  inst(mat, geo, matrices, o = {}) {
    if (!matrices.length) return;
    ensureColor(geo);
    const cells = new Map();
    matrices.forEach((m, i) => {
      const c = Math.floor(m.elements[12] / CELL);
      if (!cells.has(c)) cells.set(c, []);
      cells.get(c).push(i);
    });
    for (const [, list] of cells) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((mi, k) => { im.setMatrixAt(k, matrices[mi]); if (o.colors) im.setColorAt(k, o.colors[mi]); });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = !!o.cast; im.receiveShadow = o.receive !== false;
      if (mat.userData.depthMat && o.cast) im.customDepthMaterial = mat.userData.depthMat;
      im.computeBoundingSphere(); im.computeBoundingBox();
      this.group.add(im);
    }
  }

  light(x, y, z, color, intensity = 6, distance = 9, flicker = 0) {
    const s = { pos: new THREE.Vector3(x, y, z), color: new THREE.Color(color), intensity, distance, flicker, on: 1 };
    this.sources.push(s);
    return s;
  }

  finalize() {
    for (const [, b] of this.batches) {
      const g = merge(b.geos);
      const mesh = new THREE.Mesh(g, b.mat);
      mesh.castShadow = b.cast; mesh.receiveShadow = b.receive;
      if (b.mat.userData.depthMat && b.cast) mesh.customDepthMaterial = b.mat.userData.depthMat;
      mesh.renderOrder = b.order;
      g.computeBoundingSphere(); g.computeBoundingBox();
      this.group.add(mesh);
    }
    this.batches.clear();
    this.collider = this.soup.build();
    this.soup = null;
    return this;
  }
}
