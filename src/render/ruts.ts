import * as THREE from 'three';

/*
 * Koleiny: ciemny, świeżo przeorany pas za tylnym kołem, z jaśniejszym odsypem po bokach.
 * Jedna siatka w pętli, więc po całym biegu to nadal jedno wywołanie rysowania.
 */

// Każdy motocykl ma własny zapas, dłuższy niż okrążenie (odcinek ≥ STEP, czyli co najmniej 480 m):
// stary ślad znika dopiero za plecami, a nie przed kołem na następnym kółku.
const BIKES = 4;
const PER_BIKE = 960;
const SEGMENTS = BIKES * PER_BIKE;
const STEP = 0.5; // m między kolejnymi odcinkami

/** Przekrój śladu: ciemny środek, jasne krawędzie, zanik na zewnątrz. */
function profileTexture() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(214,152,108,0)');
  g.addColorStop(0.16, 'rgba(214,152,108,0.4)');
  g.addColorStop(0.34, 'rgba(48,22,12,0.55)');
  g.addColorStop(0.66, 'rgba(48,22,12,0.55)');
  g.addColorStop(0.84, 'rgba(214,152,108,0.4)');
  g.addColorStop(1, 'rgba(214,152,108,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createRuts() {
  const pos = new THREE.BufferAttribute(new Float32Array(SEGMENTS * 4 * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  const uv = new Float32Array(SEGMENTS * 4 * 2);
  const index: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    uv.set([0, 0, 0, 1, 1, 0, 1, 1], i * 8);
    const k = i * 4;
    index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', pos);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ map: profileTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -1; // leży na torze: szpryca i pył mają go zasłaniać, nie odwrotnie

  /** gdzie skończył się ślad każdego motocykla i jak leżała jego krawędź */
  const ends: ({ x: number; z: number; ax: number; az: number } | undefined)[] = [];
  const next = Array<number>(BIKES).fill(0);
  let changed = false;

  return {
    mesh,
    /** Koło motocykla `i` w (x, z); x = null przerywa ślad. `slip` poszerza go w uślizgu. */
    track(i: number, x: number | null, z: number, slip: number) {
      const end = ends[i];
      if (x === null) {
        ends[i] = undefined;
        return;
      }
      if (!end) {
        ends[i] = { x, z, ax: 0, az: 0 };
        return;
      }
      const dx = x - end.x;
      const dz = z - end.z;
      const length = Math.hypot(dx, dz);
      if (length < STEP) return;
      // skok o kilka metrów to nowe ustawienie (start, rollback), nie ślad
      if (length < 4) {
        const half = 0.14 + Math.min(0.3, Math.abs(slip) * 0.45);
        const ax = (-dz / length) * half;
        const az = (dx / length) * half;
        const px = end.ax || ax;
        const pz = end.az || az;
        pos.array.set(
          [end.x + px, 0.008, end.z + pz, end.x - px, 0.008, end.z - pz, x + ax, 0.008, z + az, x - ax, 0.008, z - az],
          ((i % BIKES) * PER_BIKE + next[i % BIKES]!) * 12,
        );
        next[i % BIKES] = (next[i % BIKES]! + 1) % PER_BIKE;
        changed = true;
        ends[i] = { x, z, ax, az };
      } else ends[i] = { x, z, ax: 0, az: 0 };
    },
    flush() {
      if (changed) pos.needsUpdate = true;
      changed = false;
    },
    clear() {
      (pos.array as Float32Array).fill(0);
      pos.needsUpdate = true;
      ends.length = 0;
      next.fill(0);
    },
  };
}
