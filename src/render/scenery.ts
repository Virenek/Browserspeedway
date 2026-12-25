import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius } from '../sim/track';
import type { State } from '../sim/types';
import { createCrowd } from './crowd';
import { buildLandscape } from './landscape';
import { buildTorun } from './torun';
import { createOfficials } from './officials';
import { createScoreboard } from './scoreboard';
import { bake, box, floodlight, mesh, pick } from './parts';
import type { Profile } from './quality';
import type { StadiumShade } from './stadiumShade';
import { STADIUMS } from './stadiums';
import { createTractor } from './vehicles';

// wygląd, nie symulacja: tu wolno używać Math.random

/** Park maszyn: namioty zespołów i busy za przeciwległą prostą. */
function paddock(group: THREE.Group, z: number) {
  box(group, 0x8d9096, [90, 0.04, 16], 0, 0, z);
  const roof = new THREE.ConeGeometry(2.6, 1.3, 4);
  for (let i = 0; i < 8; i++) {
    const x = -38 + i * 11;
    mesh(group, roof, pick([0xd62828, 0x1d5fd1, 0xf5f5f5, 0xf7d000]), x, 3.2, z - 3).rotation.y = Math.PI / 4;
    for (const dx of [-1.7, 1.7]) {
      for (const dz of [-1.7, 1.7]) box(group, 0xb9bcc2, [0.1, 2.6, 0.1], x + dx, 1.3, z - 3 + dz);
    }
    const van = pick([0xf4f4f4, 0x2b2e34, 0xa23b3b, 0x2b3a67]);
    box(group, van, [5, 2.2, 2.2], x + 1, 1.5, z + 3);
    box(group, 0x1c2c3c, [0.1, 0.8, 1.9], x + 3.55, 1.95, z + 3);
    for (const dx of [-0.6, 2.6]) box(group, 0x151515, [0.8, 0.8, 2.4], x + dx, 0.4, z + 3);
  }
}

export function createScenery(cfg: Config, profile: Profile, renderer: THREE.WebGLRenderer, shade: StadiumShade) {
  const group = new THREE.Group();
  const { straightLength: L, straightWidth: width, bendWidth } = cfg.track;
  const fence = innerRadius(cfg) + width;
  const end = L / 2 + innerRadius(cfg) + bendWidth; // najdalszy punkt łuku

  const classic = cfg.track.venue === 'classic';
  const crowd = createCrowd(renderer, profile.lightCrowd, profile.fanRows, profile.crowd);
  group.add(crowd.group);
  if (classic) {
    crowd.stand(L, 0, fence + 5, 0, false, 5); // prosta startowa: niska i bez dachu
    crowd.stand(L, 0, -(fence + 5), Math.PI, true);
    crowd.stand(56, end + 8, 0, Math.PI / 2, false);
    crowd.stand(56, -(end + 8), 0, -Math.PI / 2, false);
    bake(crowd.group);
  } else if (cfg.track.venue === 'torun') buildTorun(cfg, group, crowd);
  else STADIUMS[cfg.track.venue]!(cfg, group, crowd);
  crowd.finish();

  // po sklejeniu reszty, bo ekran ma własne płótno i ramę
  const scoreboard = createScoreboard(cfg);

  const officials = createOfficials(cfg, profile.lightCrowd, shade);
  group.add(officials.group);
  const landscape = buildLandscape(cfg, profile.trees);
  group.add(landscape);
  if (classic) paddock(group, -(fence + 27));
  const tractor = createTractor();
  tractor.position.set(L / 2 - 10, 0, innerRadius(cfg) - 16);
  tractor.rotation.y = 0.5;
  group.add(tractor);

  // maszty oświetleniowe z baterią lamp (pozostałe stadiony stawiają własne)
  for (const sx of classic ? [-1, 1] : []) {
    for (const sz of [-1, 1]) {
      const mast = new THREE.Group();
      mast.position.set(sx * (L / 2 + 52), 0, sz * (fence + 12));
      mast.rotation.y = Math.atan2(-mast.position.x, -mast.position.z); // lampy w stronę środka
      group.add(mast);
      mesh(mast, new THREE.CylinderGeometry(0.25, 0.5, 24, 8), 0x8b909a, 0, 12, 0);
      floodlight(mast, 25.4, 5, 3);
    }
  }

  // maszty z flagami za końcami prostych
  const flags: THREE.Mesh[] = [];
  for (let i = 0; i < (classic ? 8 : 0); i++) {
    const x = (i < 4 ? -1 : 1) * (L / 2 + 6 + (i % 4) * 5);
    const z = -(fence + 14);
    box(group, 0xd9dbe0, [0.14, 9, 0.14], x, 4.5, z);
    const geometry = new THREE.PlaneGeometry(2.2, 1.3, 10, 1);
    geometry.translate(1.1, 0, 0);
    const flag = mesh(group, geometry, pick([0xd62828, 0x1d5fd1, 0xf5f5f5, 0xf7d000, 0x2f7d3a]), x, 8.3, z);
    flag.material.side = THREE.DoubleSide;
    flags.push(flag);
  }

  // flagi falują, sędziowie się ruszają; reszta stoi w miejscu
  bake(group, [...flags, ...officials.moving]);
  group.add(scoreboard.group);

  let time = 0;
  return {
    group,
    /** tło i publiczność: za daleko albo za drogie, żeby rzucały cień */
    distant: [landscape, crowd.group] as THREE.Object3D[],
    /** to, co się rusza, nie może trafić do nieruchomego cienia stadionu */
    moving: [...flags, officials.group] as THREE.Object3D[],
    update(state: State, dt: number, colors: string[]) {
      time += dt;
      crowd.update(state, dt);
      officials.update(state, dt, colors);
      scoreboard.update(state, colors);
      flags.forEach((flag, i) => {
        const p = flag.geometry.getAttribute('position');
        for (let k = 0; k < p.count; k++) {
          const x = p.getX(k);
          p.setZ(k, Math.sin(x * 2.6 - time * 6 + i) * 0.12 * x);
        }
        p.needsUpdate = true;
      });
    },
  };
}
