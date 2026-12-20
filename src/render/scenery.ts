import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius } from '../sim/track';

// wygląd, nie symulacja: tu wolno używać Math.random
const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });

function box(group: THREE.Group, color: number, size: [number, number, number], pos: [number, number, number]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), lambert(color));
  mesh.position.set(...pos);
  group.add(mesh);
  return mesh;
}

/** Trybuna z publicznością; `dir` = 1 za dolną prostą, -1 za przeciwległą. */
function stand(group: THREE.Group, length: number, front: number, dir: number, roof: boolean) {
  const rows = 7;
  for (let row = 0; row < rows; row++) {
    box(group, row % 2 ? 0x7d828c : 0x969ba6, [length, 0.9, 1.6], [0, 0.45 + row * 0.9, dir * (front + row * 1.6)]);
  }
  const perRow = Math.floor(length / 0.9);
  const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.8, 0.4), lambert(0xffffff), rows * perRow);
  const colors = [0xd9d9d9, 0x2b3a67, 0xa23b3b, 0x3f6b45, 0xd0a63c, 0x222222, 0x6e7b8b];
  const at = new THREE.Matrix4();
  const color = new THREE.Color();
  let n = 0;
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < perRow; i++) {
      if (Math.random() < 0.25) continue;
      at.setPosition(-length / 2 + i * 0.9 + 0.45, 1.3 + row * 0.9, dir * (front + row * 1.6));
      crowd.setMatrixAt(n, at);
      crowd.setColorAt(n, color.set(colors[Math.floor(Math.random() * colors.length)]!));
      n++;
    }
  }
  crowd.count = n;
  group.add(crowd);
  if (!roof) return;
  box(group, 0x3a4150, [length + 2, 0.3, rows * 1.6 + 1], [0, rows * 0.9 + 3, dir * (front + rows * 0.8)]);
  for (let i = 0; i <= 6; i++) {
    box(group, 0x3a4150, [0.25, rows * 0.9 + 3, 0.25], [-length / 2 + (i * length) / 6, (rows * 0.9 + 3) / 2, dir * (front + rows * 1.6)]);
  }
}

export function buildScenery(cfg: Config): THREE.Group {
  const group = new THREE.Group();
  const { straightLength: L, straightWidth: width } = cfg.track;
  const fence = innerRadius(cfg) + width;

  stand(group, L, fence + 5, 1, false); // bez dachu, bo stąd patrzy kamera „z trybuny”
  stand(group, L, fence + 5, -1, true);

  // maszty oświetleniowe
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (L / 2 + 52);
      const z = sz * (fence + 12);
      box(group, 0x8b909a, [0.5, 24, 0.5], [x, 12, z]);
      box(group, 0xfff6cf, [3.5, 2, 0.6], [x, 24.5, z]).lookAt(0, 0, 0);
    }
  }

  // słupki maszyny startowej
  for (const z of [innerRadius(cfg) - 0.3, fence + 0.2]) {
    box(group, 0xe9e9e9, [0.18, 4.4, 0.18], [-0.15, 2.2, z]);
    box(group, 0xc22f2f, [0.3, 0.5, 0.3], [-0.15, 4.5, z]);
  }
  return group;
}
