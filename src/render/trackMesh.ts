import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius, pointOnTrack, trackLength } from '../sim/track';
import type { State } from '../sim/types';
import { bake } from './parts';
import type { Profile } from './quality';
import { ribbon } from './ribbon';
import { createScenery } from './scenery';
import { createStartGate } from './startGate';
import { buildSurface, grassTexture } from './surface';
import { concreteTexture, FENCE_PANELS, fenceTexture, netTexture } from './textures';

const SEGMENTS = 240;

/** Tor i trawa cienie tylko przyjmują; reszta rzuca, poza dalekim tłem i publicznością. */
function shadows(root: THREE.Object3D, receivers: THREE.Object3D[], distant: THREE.Object3D[]) {
  const skip = new Set<THREE.Object3D>();
  for (const d of distant) d.traverse((o) => skip.add(o));
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || skip.has(o)) return;
    o.castShadow = !receivers.includes(o);
  });
  for (const r of receivers) r.receiveShadow = true;
}

export function buildTrack(cfg: Config, profile: Profile) {
  const group = new THREE.Group();
  const side = THREE.DoubleSide;
  const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, side });

  const surface = buildSurface(cfg, profile.level !== 'low');
  group.add(surface);
  group.add(ribbon(cfg, { off: -0.25, h: 0.02 }, { off: 0, h: 0.02 }, lambert(0xf2f2f2)));
  const ads = fenceTexture();
  // wstęga ma u = 0..60 na okrążenie; ujemne powtórzenie, żeby od środka napisy czytały się w prawo
  const around = Math.round((trackLength(cfg) + 60) / (FENCE_PANELS * 4.5));
  ads.repeat.set(-around / 60, 0.5);
  const fence = ribbon(cfg, { off: 'outer', h: 0 }, { off: 'outer', h: 1.2 }, new THREE.MeshLambertMaterial({ map: ads }));
  // od tyłu poduszki są gładkie: inaczej z trybuny widać reklamy w lustrze
  const behind = ribbon(cfg, { off: 'outer', h: 0 }, { off: 'outer', h: 1.2 }, new THREE.MeshLambertMaterial({ color: 0x33415c, side: THREE.BackSide }));
  group.add(fence, behind);
  group.add(ribbon(cfg, { off: 'outer', h: 1.2 }, { off: 'outer', h: 1.35 }, lambert(0xffffff)));
  // betonowa opaska za bandą
  const slabs = concreteTexture();
  slabs.repeat.set(3, 1);
  const apron = ribbon(cfg, { off: 'outer', h: -0.01 }, { off: 'outer', h: -0.01, out: 4.5 },
    new THREE.MeshLambertMaterial({ map: slabs, color: 0xc4c4c4, side }));
  group.add(apron);
  // siatka i słupy za bandą na obu łukach
  const wire = netTexture();
  wire.repeat.set(6, 4);
  const net = new THREE.MeshLambertMaterial({ map: wire, alphaTest: 0.25, transparent: true, depthWrite: false, side });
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

  const scenery = createScenery(cfg, profile);
  const gate = createStartGate(cfg);
  group.add(scenery.group, gate.group);
  shadows(group, [surface, ground, infield, apron, fence], scenery.distant);
  return {
    group,
    update(state: State, dt: number, colors: string[]) {
      gate.update(state, dt);
      scenery.update(state, dt, colors);
    },
    dispose() {
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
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
