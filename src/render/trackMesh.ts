import * as THREE from 'three';
import type { Config } from '../sim/config';
import { pointOnTrack } from '../sim/track';
import { buildScenery } from './scenery';

// sim (x, y) → three (x, wysokość, -y)
const SEGMENTS = 240;

/** Wstęga wokół toru między dwiema krawędziami (offset od krawężnika, wysokość). */
function ribbon(
  cfg: Config,
  a: { off: number | 'outer'; h: number },
  b: { off: number | 'outer'; h: number },
  material: THREE.Material,
) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    for (const [j, edge] of [a, b].entries()) {
      const p = pointOnTrack(cfg, i / SEGMENTS, edge.off);
      pos.push(p.x, edge.h, -p.y);
      uv.push((i / SEGMENTS) * 60, j * 2);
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

function noiseTexture(base: [number, number, number], spread: number) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * spread; // tylko wygląd, nie symulacja
    img.data.set([base[0] + n, base[1] + n, base[2] + n, 255], i);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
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

export function buildTrack(cfg: Config): THREE.Group {
  const group = new THREE.Group();
  const side = THREE.DoubleSide;
  const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, side });

  const shale = noiseTexture([150, 82, 52], 46);
  group.add(
    ribbon(cfg, { off: 0, h: 0 }, { off: 'outer', h: 0 },
      new THREE.MeshLambertMaterial({ map: shale, side })),
  );
  // wyjeżdżona, ciemniejsza ścieżka przy krawężniku
  group.add(
    ribbon(cfg, { off: 1.2, h: 0.006 }, { off: 5.5, h: 0.006 },
      new THREE.MeshBasicMaterial({ color: 0x2a1208, side, transparent: true, opacity: 0.16, depthWrite: false })),
  );
  group.add(ribbon(cfg, { off: -0.25, h: 0.02 }, { off: 0, h: 0.02 }, lambert(0xf2f2f2)));
  group.add(
    ribbon(cfg, { off: 'outer', h: 0 }, { off: 'outer', h: 1.2 },
      new THREE.MeshLambertMaterial({ map: panelTexture(), side })),
  );
  group.add(ribbon(cfg, { off: 'outer', h: 1.2 }, { off: 'outer', h: 1.35 }, lambert(0xffffff)));

  const grass = noiseTexture([70, 118, 52], 30);
  grass.repeat.set(150, 150);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    new THREE.MeshLambertMaterial({ map: grass }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.03;
  group.add(ground);

  // linia start/meta i 4 pola startowe
  const start = pointOnTrack(cfg, 0, 0);
  const width = cfg.track.straightWidth;
  const line = (x: number, z: number, w: number, d: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), lambert(0xffffff));
    m.position.set(x, 0.01, z);
    group.add(m);
  };
  line(0, -start.y + width / 2, 0.2, width);
  for (let i = 0; i <= 4; i++) line(-1.3, -start.y + (i * width) / 4, 2.2, 0.07);

  group.add(buildScenery(cfg));
  // słupki dają punkt odniesienia dla prędkości i pozycji
  for (let i = 0; i < 24; i++) {
    const p = pointOnTrack(cfg, i / 24, -3);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.4, 0.2), lambert(0xf0c030));
    post.position.set(p.x, 0.7, -p.y);
    group.add(post);
  }
  return group;
}
