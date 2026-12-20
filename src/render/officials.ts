import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius, pointOnTrack } from '../sim/track';
import type { State } from '../sim/types';
import { standingPerson, type Outfit } from './figure';
import { box, mesh } from './parts';

/** Człowiek w czapce przodem do +x. Model dochodzi po wczytaniu, stąd pusta grupa na start. */
function person(outfit: Outfit, cap: number, ready?: (body: THREE.Object3D) => void) {
  const root = new THREE.Group();
  standingPerson(outfit)
    .then(({ root: figure, body }) => {
      root.add(figure);
      root.updateMatrixWorld(true);
      // czapka z daszkiem siada na głowie
      const head = root.worldToLocal(body.getObjectByName('Head')!.getWorldPosition(new THREE.Vector3()));
      const dome = new THREE.SphereGeometry(0.135, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      mesh(root, dome, cap, head.x + 0.015, head.y + 0.135, head.z);
      box(root, cap, [0.11, 0.015, 0.15], head.x + 0.17, head.y + 0.14, head.z);
      ready?.(body);
    })
    .catch((e) => console.error('Nie udało się wczytać modelu postaci', e));
  return root;
}

/** Ustawia kość w kierunku podanym w układzie świata (kierunki dla modelu przodem do +z). */
function raise(body: THREE.Object3D, bone: THREE.Object3D, child: THREE.Object3D, to: [number, number, number]) {
  const from = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
  const target = new THREE.Vector3(...to).normalize().applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parent.invert().multiply(new THREE.Quaternion().setFromUnitVectors(from, target)).multiply(world));
  bone.updateWorldMatrix(false, true);
}

/**
 * Sędziowie wirażowi z chorągiewkami, kierownik startu, ratownicy i karetka na murawie.
 * Po upadku sędziowie machają czerwoną flagą, a karetka włącza koguta.
 */
export function createOfficials(cfg: Config) {
  const group = new THREE.Group();

  /** stawia obiekt na murawie, przodem do toru */
  const place = (object: THREE.Object3D, s: number, offset: number) => {
    const p = pointOnTrack(cfg, s, offset);
    const out = pointOnTrack(cfg, s, offset + 1);
    object.position.set(p.x, 0, -p.y);
    object.rotation.y = Math.atan2(out.y - p.y, out.x - p.x);
    group.add(object);
  };

  const marshals = [0.135, 0.365, 0.635, 0.865].map((s) => {
    const flag = new THREE.Group();
    const pole = box(flag, 0xd9dbe0, [0.03, 0.85, 0.03], 0, 0.35, 0);
    const cloth = box(flag, 0xd62828, [0.02, 0.4, 0.55], 0, 0.56, 0.29);
    const marshal = { root: new THREE.Group(), flag, cloth, pole, body: undefined as THREE.Object3D | undefined };
    marshal.root = person({ top: 0x2a2e37, legs: 0x22252c, hair: 0x4a2f1c, skin: 0xd9a07a, vest: 0xf07800 }, 0xf5f5f5, (body) => {
      marshal.body = body;
    });
    marshal.root.add(flag);
    place(marshal.root, s, -4.6);
    return marshal;
  });

  const starter = person({ top: 0x22252c, legs: 0x22252c, hair: 0x111111, skin: 0xc98f6b, vest: 0xf0d000 }, 0x22252c);
  place(starter, 0.004, -2.2);

  // zespoły medyczne przy szczytach łuków: dwoje ratowników, nosze i torba
  for (const s of [0.25, 0.75]) {
    const team = new THREE.Group();
    for (const z of [-0.9, 0.9]) {
      const medic = person({ top: 0xc81e1e, legs: 0x1b2440, hair: 0x1c130d, skin: 0xe2b08c, vest: 0xc81e1e }, 0xf5f5f5);
      medic.position.z = z;
      team.add(medic);
      // zielony krzyż na piersi
      box(medic, 0x1f9d55, [0.02, 0.16, 0.05], 0.175, 1.33, 0.07);
      box(medic, 0x1f9d55, [0.02, 0.05, 0.16], 0.175, 1.33, 0.07);
    }
    box(team, 0xf07800, [0.55, 0.12, 1.9], -0.9, 0.12, 0);
    for (const z of [-1.05, 1.05]) box(team, 0x777c85, [0.45, 0.05, 0.25], -0.9, 0.14, z);
    box(team, 0x1f9d55, [0.35, 0.28, 0.5], 0.5, 0.14, 0);
    place(team, s, -5.5);
  }

  const ambulance = new THREE.Group();
  box(ambulance, 0xf4f4f4, [3.6, 1.9, 2.1], -0.6, 1.45, 0);
  box(ambulance, 0xf4f4f4, [1.5, 1.3, 2.05], 1.9, 1.15, 0);
  box(ambulance, 0x1c2c3c, [0.06, 0.6, 1.8], 2.66, 1.45, 0);
  for (const z of [-1.06, 1.06]) {
    box(ambulance, 0xf0c000, [5, 0.3, 0.02], 0.1, 1, z);
    box(ambulance, 0xc81e1e, [5, 0.14, 0.02], 0.1, 0.75, z);
    box(ambulance, 0x1f9d55, [0.7, 0.22, 0.03], -0.8, 1.75, z);
    box(ambulance, 0x1f9d55, [0.22, 0.7, 0.03], -0.8, 1.75, z);
  }
  const wheel = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 16);
  for (const x of [-1.7, 1.8]) {
    for (const z of [-1, 1]) mesh(ambulance, wheel, 0x151515, x, 0.42, z).rotation.x = Math.PI / 2;
  }
  const lights = [-0.6, 0.6].map((z) => box(ambulance, 0x1d3f8f, [0.3, 0.22, 0.45], 1.4, 2.5, z));
  ambulance.position.set(-cfg.track.straightLength / 2 + 8, 0, innerRadius(cfg) - 14);
  group.add(ambulance);

  let time = 0;
  return {
    group,
    /** części, które się ruszają albo świecą, więc nie wolno ich sklejać */
    moving: [...marshals.flatMap((m) => [m.cloth, m.pole]), ...lights],
    update(state: State, dt: number) {
      time += dt;
      const down = state.bikes.some((b) => b.fallen) && state.phase !== 'ready' && state.phase !== 'set';
      marshals.forEach((m, i) => {
        if (!m.body) return;
        // ręka wzdłuż ciała ze zwiniętą flagą albo uniesiona i machanie
        const swing = down ? Math.sin(time * 9 + i) * 0.45 : 0;
        const arm = m.body.getObjectByName('upperarm_r')!;
        const elbow = m.body.getObjectByName('lowerarm_r')!;
        const hand = m.body.getObjectByName('hand_r')!;
        raise(m.body, arm, elbow, down ? [swing - 0.35, 1, 0.1] : [-0.2, -1, 0]);
        raise(m.body, elbow, hand, down ? [swing, 1, 0.15] : [-0.05, -1, 0.2]);
        m.flag.position.copy(m.root.worldToLocal(hand.getWorldPosition(new THREE.Vector3())));
        m.flag.rotation.x = down ? swing : Math.PI - 0.15;
        m.cloth.scale.z = down ? 1 : 0.15;
        m.cloth.position.z = down ? 0.29 : 0.05;
      });
      lights.forEach((light, i) => {
        const on = down && Math.floor(time * 6) % 2 === i;
        light.material.emissive.set(on ? 0x2060ff : 0x000000);
      });
    },
  };
}
