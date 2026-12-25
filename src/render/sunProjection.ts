import * as THREE from 'three';
import { SUN } from './light';

/*
 * Rzut wzdłuż promieni słońca na płaski tor. Tak powstają cienie poza mapą cieni: motocykla na niskiej
 * jakości (groundShadow.ts) i całego stadionu (stadiumShade.ts).
 */

const SKEW = { x: SUN.x / SUN.y, z: SUN.z / SUN.y }; // m przesunięcia cienia na metr wysokości

/** Gdzie na torze leży cień punktu, który wisi `height` metrów nad (0, 0). */
export const shadowOf = (height: number) => ({ x: -SKEW.x * height, z: -SKEW.z * height });

/** To samo w shaderze: `at` to nazwa vec3 z położeniem w świecie, wynik to vec2 (x, z). */
export const SHADOW_OF = (at: string) => `(${at}.xz - vec2(${SKEW.x.toFixed(5)}, ${SKEW.z.toFixed(5)}) * ${at}.y)`;

/** Ustawia kamerę na prostokąt toru o środku (x, z) i połowach boków w metrach. */
export function lookAlongSun(camera: THREE.Camera, x: number, z: number, halfX: number, halfZ: number) {
  // wysokość idzie w głębię tylko po to, żeby wszystko do ok. 100 m zmieściło się w bryle widzenia
  camera.projectionMatrix.set(
    1 / halfX, -SKEW.x / halfX, 0, -x / halfX,
    0, SKEW.z / halfZ, -1 / halfZ, z / halfZ,
    0, 0.01, 0, -0.5,
    0, 0, 0, 1,
  );
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/** Scena na rzeczy, które mają już policzone położenie gdzie indziej; rysują się jako czarne sylwetki. */
export function silhouettes() {
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, depthTest: false, depthWrite: false, fog: false });
  return scene;
}
