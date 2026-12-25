import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius, pointOnTrack } from '../sim/track';
import type { State } from '../sim/types';
import { around } from './bowl';
import { buildBoards, buildFence } from './fence';
import { bake, box } from './parts';
import { buildKerb } from './kerb';
import type { Profile } from './quality';
import { ribbon } from './ribbon';
import { createScenery } from './scenery';
import type { StadiumShade } from './stadiumShade';
import { createStartGate } from './startGate';
import { buildSurface, grassMaterial, grassTexture } from './surface';
import { concreteTexture, netTexture } from './textures';

const SEGMENTS = 240;

/** Tor i trawa cienie tylko przyjmują; reszta rzuca, poza dalekim tłem i publicznością. Wysokie rzeczy przejmie potem stadiumShade.ts. */
function shadows(root: THREE.Object3D, receivers: THREE.Object3D[], distant: THREE.Object3D[]) {
  const skip = new Set<THREE.Object3D>();
  for (const d of distant) d.traverse((o) => skip.add(o));
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || skip.has(o)) return;
    o.castShadow = !receivers.includes(o);
  });
  for (const r of receivers) r.receiveShadow = true;
}

/** Pas za bandą: przetarta trawa ze szlaką, chodnik, siatka na słupkach i żółte furtki. */
function buildStrip(cfg: Config, group: THREE.Group, lawn: THREE.Texture) {
  const side = THREE.DoubleSide;
  const at = (out: number, h: number) => ({ off: 'outer' as const, h, out });
  const grass = lawn.clone();
  grass.repeat.set(1.2, 0.2);
  const verge = ribbon(cfg, at(0.2, -0.012), at(2.5, -0.012), new THREE.MeshLambertMaterial({ map: grass, color: 0xd8c3a4, side }));
  const slabs = concreteTexture();
  slabs.repeat.set(3, 1);
  const path = ribbon(cfg, at(2.5, -0.01), at(6, -0.01), new THREE.MeshLambertMaterial({ map: slabs, color: 0xb9b6ae, side }));
  group.add(verge, path);

  const wire = netTexture();
  wire.repeat.set(10, 1);
  const net = new THREE.MeshLambertMaterial({ map: wire, transparent: true, depthWrite: false, side });
  const FENCE = 2.6;
  const TALL = 1.9;
  const mesh = ribbon(cfg, at(FENCE, 0.1), at(FENCE, TALL), net);
  group.add(mesh);
  const rail = new THREE.MeshLambertMaterial({ color: 0x9a9ea3, side });
  group.add(ribbon(cfg, at(FENCE, TALL - 0.05), at(FENCE, TALL), rail));
  around(cfg, FENCE, 2.6).forEach((p, i) => {
    // co kilkadziesiąt metrów furtka dla służb
    const gate = i % 16 === 7;
    const post = box(group, gate || i % 16 === 8 ? 0xc9a62c : 0x9a9ea3, [0.07, TALL + (gate ? 0.15 : 0.05), 0.07], p.x, TALL / 2, p.z);
    post.rotation.y = p.turn;
    if (!gate) return;
    const along = { x: -p.out.z, z: p.out.x };
    for (let k = 0; k <= 8; k++) box(group, 0xc9a62c, [0.035, TALL - 0.2, 0.035], p.x + along.x * (k - 4) * 0.28, TALL / 2, p.z + along.z * (k - 4) * 0.28);
    for (const y of [0.15, 1, TALL - 0.08]) box(group, 0xc9a62c, [2.3, 0.05, 0.05], p.x, y, p.z).rotation.y = p.turn;
  });
  return { ground: [verge, path], net: mesh };
}

export function buildTrack(cfg: Config, profile: Profile, renderer: THREE.WebGLRenderer, shade: StadiumShade) {
  const group = new THREE.Group();
  const side = THREE.DoubleSide;
  const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, side });

  const surface = buildSurface(cfg, profile.level !== 'low');
  group.add(surface);
  const kerb = buildKerb(cfg, profile.level !== 'low');
  group.add(kerb);
  const fence = buildFence(cfg, profile.level !== 'low');
  group.add(fence.group);
  const lawn = grassTexture(6);
  const strip = buildStrip(cfg, group, lawn);

  const meadow = lawn.clone();
  meadow.repeat.set(1100 / 6, 1100 / 6);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1100, 1100), grassMaterial(meadow, false));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  group.add(ground);

  // murawa w środku toru; uv kształtu to metry
  const outline = Array.from({ length: SEGMENTS }, (_, i) => {
    const p = pointOnTrack(cfg, i / SEGMENTS, -0.2);
    return new THREE.Vector2(p.x, p.y);
  });
  const infield = new THREE.Mesh(
    new THREE.ShapeGeometry(new THREE.Shape(outline)),
    grassMaterial(lawn, true),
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

  // tablice reklamowe na murawie dają punkt odniesienia dla prędkości i pozycji
  group.add(buildBoards(cfg));

  bake(group); // słupki ogrodzenia i linie pól startowych

  const scenery = createScenery(cfg, profile, renderer, shade);
  const gate = createStartGate(cfg);
  group.add(scenery.group, gate.group);
  shadows(group, [surface, kerb, ground, infield, ...strip.ground, ...fence.faces], [...scenery.distant, strip.net]); // cień siatki byłby pełny jak ściany
  shade.apply(cfg, group, [gate.group, ...scenery.moving], profile.shadeWidth);
  return {
    group,
    update(state: State, dt: number, colors: string[]) {
      gate.update(state, dt);
      scenery.update(state, dt, colors);
    },
    dispose() {
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.dispose(); // macierze i kolory instancji: krzesełka i kibice
        if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose(); // każdy sędzia i ratownik ma własną teksturę kości
        o.geometry.dispose();
        for (const m of [o.material].flat()) {
          (m as THREE.MeshLambertMaterial).map?.dispose();
          (m as THREE.MeshLambertMaterial).normalMap?.dispose();
          m.dispose();
        }
      });
    },
  };
}
