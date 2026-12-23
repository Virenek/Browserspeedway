import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { weathered } from './textures';

/** Wspólne klocki do scenografii. */
export const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });

export function mesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  color: number,
  x: number,
  y: number,
  z: number,
) {
  const m = new THREE.Mesh(geometry, lambert(color));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

export const box = (
  parent: THREE.Object3D,
  color: number,
  size: [number, number, number],
  x: number,
  y: number,
  z: number,
) => mesh(parent, new THREE.BoxGeometry(...size), color, x, y, z);

const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.3, 2.05), toneMapped: false });

/** Głowica masztu: kratownica z rzędami okrągłych reflektorów świecących w +z. */
export function floodlight(parent: THREE.Object3D, y: number, columns = 6, rows = 4) {
  const [dx, dy] = [0.78, 0.8];
  const width = columns * dx + 0.3;
  for (let j = 0; j <= rows; j++) box(parent, 0x6d737b, [width, 0.09, 0.12], 0, y + (j - rows / 2) * dy, -0.12);
  for (const side of [-1, 0, 1]) box(parent, 0x6d737b, [0.1, rows * dy, 0.12], (side * width) / 2, y, -0.16);
  box(parent, 0x5b6067, [width + 0.4, 0.1, 0.9], 0, y - (rows * dy) / 2 - 0.1, -0.5); // pomost serwisowy
  const lenses: THREE.BufferGeometry[] = [];
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      const at: [number, number] = [(i - (columns - 1) / 2) * dx, y + (j - (rows - 1) / 2) * dy];
      mesh(parent, new THREE.CylinderGeometry(0.33, 0.2, 0.26, 10).rotateX(Math.PI / 2), 0x3a3e44, at[0], at[1], 0.02);
      lenses.push(new THREE.CircleGeometry(0.29, 10).translate(at[0], at[1], 0.16));
    }
  }
  const lamps = new THREE.Mesh(mergeGeometries(lenses), lit.clone());
  lamps.userData.ready = true;
  parent.add(lamps);
}

export const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;

/**
 * Skleja nieruchome jednobarwne klocki w jedną siatkę: jedno wywołanie rysowania zamiast setek.
 * Zostawia instancje, tekstury i wszystko z `keep` (to, co się potem rusza albo świeci).
 */
export function bake(root: THREE.Object3D, keep: THREE.Object3D[] = []) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const found: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || keep.includes(o) || o.userData.ready) return;
    const m = o.material;
    if (m instanceof THREE.MeshLambertMaterial && !m.map && !m.vertexColors && m.side === THREE.FrontSide) found.push(o);
  });
  if (!found.length) return;
  const geometries = found.map((o) => {
    const g = o.geometry.clone().applyMatrix4(toRoot.clone().multiply(o.matrixWorld));
    const { r, g: green, b } = o.material.color;
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([r, green, b], i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  });
  root.add(new THREE.Mesh(mergeGeometries(geometries), weathered(new THREE.MeshLambertMaterial({ vertexColors: true }))));
  for (const o of found) {
    o.removeFromParent();
    o.geometry.dispose();
    o.material.dispose();
  }
  geometries.forEach((g) => g.dispose());
}
