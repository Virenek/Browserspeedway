import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius, pointOnTrack } from '../sim/track';
import type { State } from '../sim/types';
import { bake } from './parts';
import { createScenery } from './scenery';
import { createStartGate } from './startGate';
import { buildSurface, grassTexture } from './surface';

// sim (x, y) → three (x, wysokość, -y)
const SEGMENTS = 240;

interface Edge {
  off: number | 'outer';
  h: number;
  /** dodatkowe metry na zewnątrz */
  out?: number;
}

/** Wstęga wokół toru (albo jego części `from`–`to`) między dwiema krawędziami. */
function ribbon(cfg: Config, a: Edge, b: Edge, material: THREE.Material, from = 0, to = 1) {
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

/** Banda z dmuchanych paneli w dwóch kolorach, bez reklam. */
function panelTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2f5d9e';
  ctx.fillRect(0, 0, 128, 32);
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, 40, 32);
  ctx.fillStyle = '#0004';
  ctx.fillRect(0, 0, 3, 32);
  ctx.fillRect(64, 0, 3, 32);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(1.5, 0.5);
  return t;
}

/** Siatka ochronna na łukach. */
function meshTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = '#c9ccd2';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(12, 3);
  return t;
}

export function buildTrack(cfg: Config) {
  const group = new THREE.Group();
  const side = THREE.DoubleSide;
  const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, side });

  group.add(buildSurface(cfg));
  group.add(ribbon(cfg, { off: -0.25, h: 0.02 }, { off: 0, h: 0.02 }, lambert(0xf2f2f2)));
  group.add(
    ribbon(cfg, { off: 'outer', h: 0 }, { off: 'outer', h: 1.2 },
      new THREE.MeshLambertMaterial({ map: panelTexture(), side })),
  );
  group.add(ribbon(cfg, { off: 'outer', h: 1.2 }, { off: 'outer', h: 1.35 }, lambert(0xffffff)));
  // betonowa opaska za bandą
  group.add(ribbon(cfg, { off: 'outer', h: -0.01 }, { off: 'outer', h: -0.01, out: 4.5 }, lambert(0x9a9c9f)));
  // siatka i słupy za bandą na obu łukach
  const net = new THREE.MeshLambertMaterial({ map: meshTexture(), alphaTest: 0.4, side });
  for (const [from, to] of [
    [0.1, 0.4],
    [0.6, 0.9],
  ] as const) {
    group.add(ribbon(cfg, { off: 'outer', h: 1.3, out: 1.4 }, { off: 'outer', h: 3.2, out: 1.4 }, net, from, to));
    for (let i = 0; i <= 14; i++) {
      const p = pointOnTrack(cfg, from + ((to - from) * i) / 14, 'outer');
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.3, 0.14), lambert(0x6d7178));
      post.position.set(p.x + Math.sin(p.heading) * 1.45, 1.65, -(p.y - Math.cos(p.heading) * 1.45));
      group.add(post);
    }
  }

  const grass = grassTexture(6, false);
  grass.repeat.set(1100 / 6, 1100 / 6);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1100, 1100), new THREE.MeshLambertMaterial({ map: grass }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  group.add(ground);

  // murawa w środku toru z pasami po koszeniu; uv kształtu to metry
  const outline = Array.from({ length: SEGMENTS }, (_, i) => {
    const p = pointOnTrack(cfg, i / SEGMENTS, -0.2);
    return new THREE.Vector2(p.x, p.y);
  });
  const infield = new THREE.Mesh(
    new THREE.ShapeGeometry(new THREE.Shape(outline)),
    new THREE.MeshLambertMaterial({ map: grassTexture(10, true) }),
  );
  infield.rotation.x = -Math.PI / 2;
  infield.position.y = -0.005;
  group.add(infield);

  // linia start/meta i 4 pola startowe
  const width = cfg.track.straightWidth;
  const line = (x: number, z: number, w: number, d: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), lambert(0xe6dfd2));
    m.position.set(x, 0.005, z);
    group.add(m);
  };
  line(0, innerRadius(cfg) + width / 2, 0.2, width);
  for (let i = 0; i <= 4; i++) line(-1.3, innerRadius(cfg) + (i * width) / 4, 2.2, 0.07);

  // słupki dają punkt odniesienia dla prędkości i pozycji
  for (let i = 0; i < 24; i++) {
    const p = pointOnTrack(cfg, i / 24, -3);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.4, 0.2), lambert(0xf0c030));
    post.position.set(p.x, 0.7, -p.y);
    group.add(post);
  }

  bake(group); // słupki i linie pól startowych

  const scenery = createScenery(cfg);
  const gate = createStartGate(cfg);
  group.add(scenery.group, gate.group);
  return {
    group,
    update(state: State, dt: number) {
      gate.update(state, dt);
      scenery.update(state, dt);
    },
    dispose() {
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of [o.material].flat()) {
          (m as THREE.MeshLambertMaterial).map?.dispose();
          m.dispose();
        }
      });
    },
  };
}
