import * as THREE from 'three';

const COUNT = 600;

/** Szpryca spod tylnego koła. Czysta ozdoba, więc może używać Math.random. */
export function createDust() {
  const pos = new Float32Array(COUNT * 3).fill(-100);
  const vel = new Float32Array(COUNT * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0x7a3b22, size: 0.11 }));
  points.frustumCulled = false;
  let next = 0;

  return {
    points,
    emit(x: number, y: number, z: number, dx: number, dz: number, amount: number) {
      for (let n = 0; n < amount; n++) {
        const i = next * 3;
        next = (next + 1) % COUNT;
        pos.set([x, y, z], i);
        const speed = 4 + Math.random() * 7;
        vel.set(
          [dx * speed + (Math.random() - 0.5) * 3, 1 + Math.random() * 3.5, dz * speed + (Math.random() - 0.5) * 3],
          i,
        );
      }
    },
    update(dt: number) {
      for (let i = 0; i < COUNT * 3; i += 3) {
        if (pos[i + 1]! < 0) continue;
        vel[i + 1]! -= 9.81 * dt;
        for (let k = 0; k < 3; k++) pos[i + k]! += vel[i + k]! * dt;
      }
      geometry.attributes.position!.needsUpdate = true;
    },
    clear() {
      pos.fill(-100);
    },
  };
}
