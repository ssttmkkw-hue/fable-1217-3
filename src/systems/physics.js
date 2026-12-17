// Collision world: static triangle soups (one BVH per zone) plus moving colliders
// (platforms, doors, pushable stones). The hero is a capsule resolved against both.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export const SURF = { grass: 0, dirt: 1, stone: 2, wood: 3, water: 4, crystal: 5 };

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _box = new THREE.Box3(), _seg = new THREE.Line3(), _ray = new THREE.Ray(), _m = new THREE.Matrix4(), _n = new THREE.Vector3();

/** Accumulates world-space triangles tagged with a surface type. */
export class ColliderSoup {
  constructor() { this.pos = []; this.surf = []; }
  add(geo, matrix, surf = SURF.stone) {
    const p = geo.attributes.position, idx = geo.index;
    const n = idx ? idx.count : p.count;
    for (let i = 0; i < n; i++) {
      _v.fromBufferAttribute(p, idx ? idx.getX(i) : i);
      if (matrix) _v.applyMatrix4(matrix);
      this.pos.push(_v.x, _v.y, _v.z); this.surf.push(surf);
    }
  }
  /** Axis-aligned or rotated box collider. */
  box(cx, cy, cz, w, h, d, ry = 0, surf = SURF.stone, rx = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    _m.makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(cx, cy, cz);
    this.add(g, _m, surf);
  }
  /** Vertical invisible wall along a polyline [[x,z],...] from y0 to y1. */
  wall(pts, y0, y1) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      this.pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
      for (let k = 0; k < 6; k++) this.surf.push(SURF.stone);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    const surf = new Uint8Array(this.surf);
    const bvh = new MeshBVH(g, { maxLeafTris: 8 });
    g.computeBoundingBox();
    this.pos = null;
    return { geometry: g, bvh, surf, box: g.boundingBox.clone() };
  }
}

function surfOf(c, faceIndex) {
  if (c.surfConst !== undefined) return c.surfConst;
  const i = c.geometry.index ? c.geometry.index.getX(faceIndex * 3) : faceIndex * 3;
  return c.surf[i];
}

export class Physics {
  constructor() { this.statics = []; this.dynamics = []; }
  addStatic(col) { this.statics.push(col); return col; }
  /** A moving collider. `object` supplies matrixWorld (rigid transforms only). */
  addDynamic(object, geometry, surf = SURF.stone) {
    const g = geometry.index || geometry.attributes.normal ? new THREE.BufferGeometry().setAttribute('position', geometry.attributes.position.clone()) : geometry;
    if (geometry.index) g.setIndex(geometry.index.clone());
    const bvh = new MeshBVH(g);
    g.computeBoundingBox();
    const c = { object, geometry: g, bvh, surfConst: surf, inv: new THREE.Matrix4(), prev: new THREE.Matrix4(), delta: new THREE.Matrix4(), enabled: true, box: new THREE.Box3(), dynamic: true };
    object.updateMatrixWorld(true);
    c.prev.copy(object.matrixWorld); c.inv.copy(object.matrixWorld).invert();
    c.box.copy(g.boundingBox).applyMatrix4(object.matrixWorld);
    this.dynamics.push(c);
    return c;
  }
  /** Call once per frame after moving platforms have been animated. */
  syncDynamics() {
    for (const c of this.dynamics) {
      c.object.updateMatrixWorld(true);
      c.delta.copy(c.inv).premultiply(c.object.matrixWorld); // new * inverse(old)
      c.prev.copy(c.object.matrixWorld);
      c.inv.copy(c.object.matrixWorld).invert();
      c.box.copy(c.geometry.boundingBox).applyMatrix4(c.object.matrixWorld);
    }
  }

  /**
   * Pushes a capsule (segment a-b, radius r) out of all geometry. Mutates a/b.
   * Returns the list of dynamic colliders touched (for pushing).
   */
  resolveCapsule(a, b, r, touched = null) {
    _box.makeEmpty(); _box.expandByPoint(a); _box.expandByPoint(b); _box.min.addScalar(-r); _box.max.addScalar(r);
    for (const c of this.statics) {
      if (!c.box.intersectsBox(_box)) continue;
      _seg.start.copy(a); _seg.end.copy(b);
      this._cast(c.bvh, r, _box);
      a.copy(_seg.start); b.copy(_seg.end);
      _box.makeEmpty(); _box.expandByPoint(a); _box.expandByPoint(b); _box.min.addScalar(-r); _box.max.addScalar(r);
    }
    for (const c of this.dynamics) {
      if (!c.enabled || !c.box.intersectsBox(_box)) continue;
      _seg.start.copy(a).applyMatrix4(c.inv); _seg.end.copy(b).applyMatrix4(c.inv);
      const lb = new THREE.Box3().makeEmpty(); lb.expandByPoint(_seg.start); lb.expandByPoint(_seg.end); lb.min.addScalar(-r); lb.max.addScalar(r);
      const before = _v2.copy(_seg.start);
      this._cast(c.bvh, r, lb);
      if (touched && before.distanceToSquared(_seg.start) > 1e-10) touched.push(c);
      a.copy(_seg.start).applyMatrix4(c.object.matrixWorld); b.copy(_seg.end).applyMatrix4(c.object.matrixWorld);
      _box.makeEmpty(); _box.expandByPoint(a); _box.expandByPoint(b); _box.min.addScalar(-r); _box.max.addScalar(r);
    }
  }
  _cast(bvh, r, box) {
    bvh.shapecast({
      intersectsBounds: (bx) => bx.intersectsBox(box),
      intersectsTriangle: (tri) => {
        const d = tri.closestPointToSegment(_seg, _v, _n);
        if (d < r) {
          const depth = r - d;
          _n.sub(_v);
          if (_n.lengthSq() < 1e-12) tri.getNormal(_n); else _n.normalize();
          _seg.start.addScaledVector(_n, depth); _seg.end.addScaledVector(_n, depth);
        }
      },
    });
  }

  /** Nearest hit along a ray. Returns { point, normal, distance, surf, collider } or null. */
  raycast(origin, dir, maxDist = 100, includeDynamic = true) {
    let best = null;
    _ray.origin.copy(origin); _ray.direction.copy(dir);
    for (const c of this.statics) {
      if (!_ray.intersectsBox(c.box)) continue;
      const h = c.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, maxDist);
      if (h && h.distance <= maxDist && (!best || h.distance < best.distance)) best = { point: h.point.clone(), normal: h.face.normal.clone(), distance: h.distance, surf: surfOf(c, h.faceIndex), collider: c };
    }
    if (includeDynamic) for (const c of this.dynamics) {
      if (!c.enabled) continue;
      const lr = new THREE.Ray(origin.clone().applyMatrix4(c.inv), dir.clone().transformDirection(c.inv));
      const h = c.bvh.raycastFirst(lr, THREE.DoubleSide, 0, maxDist);
      if (h && h.distance <= maxDist && (!best || h.distance < best.distance)) {
        best = { point: h.point.clone().applyMatrix4(c.object.matrixWorld), normal: h.face.normal.clone().transformDirection(c.object.matrixWorld), distance: h.distance, surf: c.surfConst, collider: c };
      }
    }
    if (best && best.normal.dot(dir) > 0) best.normal.negate();
    return best;
  }

  /** True if an oriented box (Box3 in the space of `matrix`) intersects static geometry or other dynamics. */
  boxBlocked(box, matrix, ignore = null) {
    const wb = new THREE.Box3().copy(box).applyMatrix4(matrix);
    for (const c of this.statics) {
      if (!c.box.intersectsBox(wb)) continue;
      if (c.bvh.intersectsBox(box, matrix)) return true;
    }
    for (const c of this.dynamics) {
      if (c === ignore || !c.enabled || !c.box.intersectsBox(wb)) continue;
      _m.copy(c.inv).multiply(matrix);
      if (c.bvh.intersectsBox(box, _m)) return true;
    }
    return false;
  }
}
