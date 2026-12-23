import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { frontPlate, paintBike, sidePanels, type Look } from './livery';
import type { Leg } from './launch';
import { createRider, type Rider } from './rider';

export interface BikeModel {
  root: THREE.Group; // pozycja i kierunek
  lean: THREE.Group; // pochylenie
  front: THREE.Group; // kierownica z przednim kołem
  wheels: THREE.Object3D[]; // obracane wokół osi z; puste, dopóki model się nie wczyta
  wheelRadius: number;
  /**
   * Ustawia zawodnika po zmianie pochylenia i skrętu; turn to pochylenie w łuku [rad].
   * sway i roll to po zderzeniu wychył tułowia i motocykla [rad], + w prawo.
   */
  pose(turn: number, sway?: number, roll?: number, crouch?: number, legs?: readonly Leg[]): void;
  /** uniesienie przodu wokół styku tylnego koła z torem [rad]; przed pose */
  wheelie(angle: number): void;
  /** zamiast pose, gdy zawodnik leży */
  crash: Rider['crash'];
}

/** Własny model ze scripts/bike.py, części: body, rearWheel, front (w nim frontWheel). */
let source: Promise<THREE.Group> | undefined;
const loadBike = () =>
  (source ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/bike.glb`).then((gltf) => gltf.scene));

// pochylenie główki ramy względem pionu
const RAKE = Math.atan2(0.257, 0.52);

/** Motocykl z zawodnikiem; oś +x to przód. */
export function createBikeModel(look: Look): BikeModel {
  const { color: helmetColor, suit } = look;
  const root = new THREE.Group();
  const lean = new THREE.Group();
  root.add(lean);

  // skręt odbywa się wokół pochylonej osi główki ramy
  const head = new THREE.Group();
  head.rotation.z = RAKE;
  const front = new THREE.Group();
  const frontParts = new THREE.Group();
  frontParts.rotation.z = -RAKE;
  head.add(front);
  front.add(frontParts);
  lean.add(head);

  const rider = createRider(helmetColor, suit);
  lean.add(rider.root);
  const pose = (turn: number, sway = 0, roll = 0, crouch = 0, legs?: readonly Leg[]) =>
    rider.pose(lean, frontParts, head.position, turn, sway, roll, crouch, legs);
  const wheelie = (angle: number) => {
    const x = model.wheels[0]?.position.x ?? -0.65;
    lean.rotation.z = angle;
    lean.position.x = x * (1 - Math.cos(angle));
    lean.position.y -= x * Math.sin(angle);
  };
  const model: BikeModel = { root, lean, front, wheels: [], wheelRadius: 0.35, pose, wheelie, crash: rider.crash };
  loadBike()
    .then((source) => {
      const parts = source.clone(); // geometria jest wspólna, materiały maluje się osobno
      const part = (name: string) => parts.getObjectByName(name)!;
      const frontPart = part('front');
      paintBike(parts, look);
      head.position.copy(frontPart.position);
      const plate = frontPlate(look);
      plate.position.set(0.53, 0.9, 0).sub(frontPart.position);
      frontParts.add(plate);
      frontPart.position.set(0, 0, 0);
      model.wheels.push(part('rearWheel'), part('frontWheel'));
      lean.add(part('body'), part('rearWheel'));
      frontParts.add(frontPart);
    })
    .catch((e) => console.error('Nie udało się wczytać modelu motocykla', e));

  lean.add(sidePanels(look));

  // prosty cień, żeby motocykl stał na torze
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(1.15, 0.45, 1);
  shadow.position.y = 0.012;
  root.add(shadow);

  return model;
}
