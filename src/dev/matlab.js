// Developer lab: material showcase
import * as THREE from 'three';
import { M, TEX } from '../gfx/materials.js';
import { ensureColor } from '../core/util.js';
export function buildMatLab(gfx) {
  const { scene, camera } = gfx;
  const names = ['bark', 'rock', 'caveRock', 'bricks', 'flagstone', 'grass', 'dirt', 'wood', 'shingles', 'fabric', 'leather', 'metal', 'moss', 'carved', 'leaves'];
  names.forEach((n, i) => {
    const t = TEX[n];
    const mat = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.orm, metalnessMap: n === 'metal' ? t.orm : null, metalness: n === 'metal' ? 1 : 0, alphaTest: n === 'leaves' ? 0.4 : 0, side: THREE.DoubleSide });
    const x = (i % 5) * 2.3 - 4.6, y = 3.4 - Math.floor(i / 5) * 2.3;
    const p = new THREE.Mesh(ensureColor(new THREE.PlaneGeometry(2.2, 2.2)), mat);
    p.position.set(x, y, 0); scene.add(p);
  });
  const sun = new THREE.DirectionalLight(0xfff0d8, 3); sun.position.set(-3, 4, 6); scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x445533, 0.8));
  camera.position.set(0, 1.1, 11.5); camera.lookAt(0, 1.1, 0); camera.fov = 36; camera.updateProjectionMatrix();
}
