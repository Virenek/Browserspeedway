import * as THREE from 'three';
import type { Config } from '../sim/config';
import { pointOnTrack } from '../sim/track';

// sim (x, y) → three (x, wysokość, -y)
const SEGMENTS = 240;

interface Edge {
  off: number | 'outer';
  h: number;
  /** dodatkowe metry na zewnątrz */
  out?: number;
}

/** Wstęga wokół toru (albo jego części `from`–`to`) między dwiema krawędziami. */
export function ribbon(cfg: Config, a: Edge, b: Edge, material: THREE.Material, from = 0, to = 1) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const s = from + ((to - from) * i) / SEGMENTS;
    for (const [j, edge] of [a, b].entries()) {
      const p = pointOnTrack(cfg, s, edge.off);
      // p.heading to kierunek jazdy, więc na zewnątrz jest 90° w prawo od niego
      const out = edge.out ?? 0;
      pos.push(p.x + Math.sin(p.heading) * out, edge.h, -(p.y - Math.cos(p.heading) * out));
      uv.push(s * 60, j * 2);
    }
    if (i < SEGMENTS) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}
