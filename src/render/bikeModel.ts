import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface BikeModel {
  root: THREE.Group; // pozycja i kierunek
  lean: THREE.Group; // pochylenie
  front: THREE.Group; // kierownica z przednim kołem
  wheels: THREE.Object3D[]; // obracane wokół osi z; puste, dopóki model się nie wczyta
  wheelRadius: number;
}

let source: Promise<THREE.Group> | undefined;
const loadBike = () =>
  (source ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/bike.glb`).then((gltf) => {
    gltf.scene.traverse((o) => {
      // bez mapy otoczenia metal byłby prawie czarny
      if (o instanceof THREE.Mesh) (o.material as THREE.MeshStandardMaterial).metalness = 0.15;
    });
    return gltf.scene;
  }));

// pochylenie główki ramy względem pionu
const RAKE = Math.atan2(0.257, 0.52);

const mat = (color: number) => new THREE.MeshLambertMaterial({ color });

/** Motocykl i zawodnik z prymitywów; oś +x to przód. */
export function createBikeModel(helmetColor: number): BikeModel {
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

  const model: BikeModel = { root, lean, front, wheels: [], wheelRadius: 0.35 };
  loadBike()
    .then((source) => {
      const parts = source.clone(); // geometria i materiały są wspólne dla wszystkich motocykli
      const part = (name: string) => parts.getObjectByName(name)!;
      const frontPart = part('front');
      head.position.copy(frontPart.position);
      frontPart.position.set(0, 0, 0);
      model.wheels.push(part('rearWheel'), part('frontWheel'));
      lean.add(part('body'), part('rearWheel'));
      frontParts.add(frontPart);
    })
    .catch((e) => console.error('Nie udało się wczytać modelu motocykla', e));

  const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z = 0, tilt = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.rotation.z = tilt;
    lean.add(mesh);
    return mesh;
  };

  const suit = mat(0x22252c);
  box(suit, 0.34, 0.6, 0.38, -0.3, 1.12, 0, -0.6); // tułów
  box(mat(helmetColor), 0.3, 0.3, 0.4, -0.26, 1.16, 0, -0.6); // plastron
  for (const z of [0.17, -0.17]) {
    box(suit, 0.46, 0.14, 0.14, -0.2, 0.82, z); // uda
    box(suit, 0.12, 0.46, 0.12, 0.02, 0.62, z * 1.25, 0.25); // golenie
  }
  box(suit, 0.55, 0.1, 0.1, 0.08, 1.17, 0.26, -0.15); // ręce
  box(suit, 0.55, 0.1, 0.1, 0.08, 1.17, -0.26, -0.15);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), mat(helmetColor));
  helmet.position.set(0.02, 1.5, 0);
  lean.add(helmet);
  box(mat(0x151515), 0.14, 0.1, 0.34, 0.16, 1.51); // gogle
  box(mat(helmetColor), 0.34, 0.24, 0.02, -0.52, 0.72, 0.13); // tablice w kolorze kasku
  box(mat(helmetColor), 0.34, 0.24, 0.02, -0.52, 0.72, -0.13);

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
