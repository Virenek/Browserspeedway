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
