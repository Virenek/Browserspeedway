import * as THREE from 'three';
import { box, lambert, mesh, pick } from './parts';

/** Niebo z gradientem i chmurami; nie łapie mgły i jest zawsze w tle. */
function sky() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#3f74b8');
  gradient.addColorStop(0.7, '#86b0da');
  gradient.addColorStop(1, '#b9d0e4');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * 1024;
    const y = 90 + Math.random() * 140;
    const size = 12 + Math.random() * 30;
    for (let k = 0; k < 14; k++) {
      const px = x + (Math.random() - 0.5) * size * 4;
      const py = y + (Math.random() - 0.5) * size * 0.6;
      const r = size * (0.4 + Math.random() * 0.6);
      // druga kopia domyka chmurę na szwie
      for (const wrap of [0, -1024, 1024]) {
        const puff = ctx.createRadialGradient(px + wrap, py, 0, px + wrap, py, r);
        puff.addColorStop(0, 'rgba(255,255,255,0.22)');
        puff.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = puff;
        ctx.fillRect(px + wrap - r, py - r, r * 2, r * 2);
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.SphereGeometry(520, 32, 24),
    new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
}

function trees(group: THREE.Group) {
  const count = 520;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 2.4, 6), lambert(0x5b4030), count);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.2, 0), lambert(0xffffff), count);
  const pine = new THREE.InstancedMesh(new THREE.ConeGeometry(2, 6, 7), lambert(0xffffff), count);
  const at = new THREE.Matrix4();
  const color = new THREE.Color();
  const q = new THREE.Quaternion();
  let crowns = 0;
  let pines = 0;
  for (let n = 0; n < count; n++) {
    // pierścień wokół stadionu (elipsa, bo stadion jest wydłużony)
    const a = Math.random() * Math.PI * 2;
    const far = 1 + Math.random() * Math.random() * 1.1;
    const x = Math.cos(a) * 135 * far + (Math.random() - 0.5) * 12;
    const z = Math.sin(a) * 100 * far + (Math.random() - 0.5) * 12;
    const size = 0.7 + Math.random() * 0.8;
    const scale = new THREE.Vector3(size, size, size);
    trunk.setMatrixAt(n, at.compose(new THREE.Vector3(x, 1.2 * size, z), q, scale));
    if (Math.random() < 0.55) {
      crown.setMatrixAt(crowns, at.compose(new THREE.Vector3(x, 3.6 * size, z), q, scale));
      crown.setColorAt(crowns++, color.set(pick([0x3f7a34, 0x55893a, 0x2f6330, 0x6d8f35])));
    } else {
      pine.setMatrixAt(pines, at.compose(new THREE.Vector3(x, 4.6 * size, z), q, scale));
      pine.setColorAt(pines++, color.set(pick([0x24503a, 0x2c5c34, 0x1f4630])));
    }
  }
  crown.count = crowns;
  pine.count = pines;
  group.add(trunk, crown, pine);
}

export function buildLandscape(): THREE.Group {
  const group = new THREE.Group();
  group.add(sky());
  trees(group);

  // wzgórza na horyzoncie
  const hill = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + Math.random() * 0.2;
    const r = 320 + Math.random() * 50;
    mesh(group, hill, pick([0x4d6e45, 0x5a7a4c, 0x45664a]), Math.cos(a) * r, -1, Math.sin(a) * r).scale.set(
      60 + Math.random() * 45,
      16 + Math.random() * 26,
      60 + Math.random() * 45,
    );
  }

  // domy i hale za stadionem
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + Math.random() * 0.12;
    const x = Math.cos(a) * (170 + Math.random() * 70);
    const z = Math.sin(a) * (125 + Math.random() * 60);
    const w = 6 + Math.random() * 8;
    const h = 3 + Math.random() * (i % 9 === 0 ? 12 : 4);
    const house = new THREE.Group();
    house.position.set(x, 0, z);
    house.rotation.y = Math.random() * Math.PI;
    group.add(house);
    box(house, pick([0xd9d2c3, 0xc7b299, 0xb9bfc6, 0xcf9a7a]), [w, h, 7], 0, h / 2, 0);
    box(house, pick([0x8c3b2a, 0x5a4a45, 0x6b6f78]), [w + 0.6, 0.7, 7.6], 0, h + 0.3, 0);
  }
  return group;
}
