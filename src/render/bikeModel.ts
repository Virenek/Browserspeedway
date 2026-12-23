import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fuse, gearMaterial, type Finish } from './gear';
import { bikeLivery, frontPlate, liveryUv, type Look } from './livery';
import { createRider, type Posture, type Rider } from './rider';

export interface BikeModel {
  root: THREE.Group; // pozycja i kierunek
  lean: THREE.Group; // pochylenie
  front: THREE.Group; // kierownica z przednim kołem
  wheels: THREE.Object3D[]; // obracane wokół osi z; puste, dopóki model się nie wczyta
  wheelRadius: number;
  /** Układa zawodnika; wołać po ustawieniu pochylenia i kierownicy. */
  pose(posture?: Posture): void;
  /** uniesienie przodu wokół styku tylnego koła z torem [rad]; przed pose */
  wheelie(angle: number): void;
  /** zamiast pose, gdy zawodnik leży */
  crash: Rider['crash'];
  hips: Rider['hips'];
  /** ciemny styk opon z torem; chowany, gdy motocykl leży */
  contact: THREE.Mesh;
}

/** Własny model ze scripts/bike.py, części: body, rearWheel, front (w nim frontWheel). */
let source: Promise<THREE.Group> | undefined;
const loadBike = () =>
  (source ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/bike.glb`).then(({ scene }) => {
    for (const name of ['body', 'rearWheel', 'front', 'frontWheel']) {
      const node = scene.getObjectByName(name)!;
      const wheel = name.endsWith('Wheel');
      const { x: ox, y: oy } = node.position; // przód jest w układzie osi skrętu
      fuse(node, (material, x, y, z, { color, metalness, roughness }) => {
        const f = { color, metal: metalness, rough: roughness };
        return wheel ? wheelFinish(f, material, Math.hypot(x, y)) : partFinish(f, material, x + ox, y + oy, z);
      }, blank);
    }
    return scene;
  }));

const blank = new THREE.MeshBasicMaterial(); // zanim zawodnik dostanie własne malowanie
type Metal = Pick<Finish, 'color' | 'metal' | 'rough'>;

/** Koło: bieżnik jest cały w szlace, bok opony i obręcz tylko przykurzone. */
function wheelFinish(f: Metal, material: string, r: number): Finish {
  if (material !== 'tyre') return { ...f, grime: r > 0.2 ? 0.22 : 0.12 };
  const groove = r > 0.31 && r < 0.334 ? 0.78 : r > 0.34 && r < 0.354 ? 0.78 : 0.5; // starte wierzchy kostek są ciemniejsze niż rowki
  return { ...f, grime: groove };
}

const HEAT = [new THREE.Color(0.42, 0.28, 0.14), new THREE.Color(0.26, 0.22, 0.3), new THREE.Color(0.5, 0.45, 0.36)];

/** Reszta: im niżej i bliżej tylnego koła, tym więcej brudu. */
function partFinish(f: Metal, material: string, x: number, y: number, z: number): Finish {
  const { smoothstep } = THREE.MathUtils;
  const grime = 0.05 + 0.24 * smoothstep(0.62 - y, 0, 0.45) + 0.14 * smoothstep(-x, 0.35, 0.8);
  if (material === 'tank') return { ...f, metal: 0, rough: 0.34, grime: grime * 0.8, livery: 1, uv: liveryUv(x, y, z) };
  if (material !== 'exhaust') return { ...f, grime };
  // rura przy głowicy jest słomkowa, dalej fioletowa i dopiero potem stalowa
  const heat = Math.hypot(x - 0.24, y - 0.57, z - 0.06);
  const color = heat < 0.1 ? HEAT[0]!.clone().lerp(HEAT[1]!, heat / 0.1)
    : heat < 0.24 ? HEAT[1]!.clone().lerp(HEAT[2]!, (heat - 0.1) / 0.14)
    : HEAT[2]!.clone().lerp(f.color, Math.min(1, (heat - 0.24) / 0.2));
  return { ...f, color, grime: grime * 0.8 };
}

// pochylenie główki ramy względem pionu
const RAKE = Math.atan2(0.257, 0.52);

/** Styk opon z torem: dwa wąskie, miękkie ślady tam, gdzie światło nieba już nie dochodzi. */
function contactPatches() {
  const patch = (x: number, long: number, wide: number) => {
    const g = new THREE.RingGeometry(0, 1, 16, 2);
    const p = g.getAttribute('position');
    const color = Array.from({ length: p.count }, (_, i) => [0, 0, 0, [1, 0.45, 0][Math.round(Math.hypot(p.getX(i), p.getY(i)) * 2)]!]);
    g.setAttribute('color', new THREE.Float32BufferAttribute(color.flat(), 4));
    return g.scale(long, wide, 1).rotateX(-Math.PI / 2).translate(x, 0.012, 0);
  };
  return mergeGeometries([patch(-0.65, 0.3, 0.13), patch(0.687, 0.26, 0.09)])!;
}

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

  const rider = createRider(helmetColor, suit, look.env);
  lean.add(rider.root);
  const pose = (posture: Posture = {}) => rider.pose(lean, frontParts, head.position, posture);
  const wheelie = (angle: number) => {
    const x = model.wheels[0]?.position.x ?? -0.65;
    lean.rotation.z = angle;
    lean.position.x = x * (1 - Math.cos(angle));
    lean.position.y -= x * Math.sin(angle);
  };
  const contact = new THREE.Mesh(
    contactPatches(),
    new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false }),
  );
  root.add(contact);
  const model: BikeModel = { root, lean, front, wheels: [], wheelRadius: 0.35, pose, wheelie, crash: rider.crash, hips: rider.hips, contact };
  loadBike()
    .then((source) => {
      const parts = source.clone(); // geometria jest wspólna, materiały maluje się osobno
      const part = (name: string) => parts.getObjectByName(name)!;
      const frontPart = part('front');
      const material = gearMaterial(look.env, bikeLivery(look));
      parts.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = material;
      });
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

  return model;
}
