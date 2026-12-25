import * as THREE from 'three';
import { createRagdoll, JOINTS, type Joint, type Pose, type Ragdoll, type Wall } from './ragdoll';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Leg } from './launch';
import type { Suit } from '../ui/riders';
import { fuse, gearMaterial, type Finish, type Painted } from './gear';
import type { Look } from './livery';
import { PIECES, suitMaterial } from './suit';

/**
 * Zawodnik: szkielet z „Universal Base Characters” (Quaternius, CC0), strój i kask ze scripts/rider.py.
 * Poza jest liczona w kodzie z punktów styku z motocyklem. Współrzędne jak w motocyklu:
 * +x przód, +y góra, +z prawa strona.
 */
let source: Promise<THREE.Group> | undefined;
const load = () =>
  (source ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kit.glb`).then(({ scene }) => {
    fuseSuit(scene);
    return scene;
  }));

const SCALE = 0.94;
const PELVIS = new THREE.Vector3(-0.33, 0.79, 0); // pośladki dotykają siodła
const PEG = new THREE.Vector3(-0.04, 0.46, 0.2); // kostka nad podnóżkiem, strona prawa
const GRIP = new THREE.Vector3(0.233, 1.112, 0.36); // nadgarstek; dłoń zamyka się na manetce, strona prawa
const CURL = [['01', 0.85], ['02', 1.1], ['03', 0.8]] as const; // zgięcie kolejnych paliczków
// kość: pochylenie w przód (ujemne) [rad], udział w ruchach tułowia, udział w przechyle do środka łuku,
// skłon przy ruszaniu, wychył po zderzeniu. Do środka wychodzą biodra i dół pleców, a góra wraca,
// dlatego linia barków idzie prawie równolegle do kierownicy, zamiast stawać pionowo.
const SPINE: [string, number, number, number, number, number][] = [
  ['pelvis', -0.15, 0.2, 0.45, 0, 0],
  ['spine_01', -0.22, 0.35, 0.6, 0.36, 0.6],
  ['spine_02', -0.2, 0.3, -0.5, 0.2, 0.4],
  ['spine_03', -0.12, 0.15, -0.8, 0, 0],
];

// kto oddaje brakujące centymetry do manetki: kość, część braku i największy obrót [rad]
const LEND = [['clavicle', 1, 0.4], ['spine_03', 0.4, 0.3], ['spine_02', 0.55, 0.3], ['spine_01', 1, 0.3], ['clavicle', 1, 0.15]] as const;

export interface Rider {
  /** Po upadku: zawodnik spada z motocykla i koziołkuje; (vx, vz) to jego prędkość w chwili upadku. */
  crash(dt: number, vx: number, vz: number, wall?: Wall): void;
  root: THREE.Group;
  /** Gdzie są biodra w świecie; undefined, dopóki model się nie wczyta. */
  hips(): THREE.Vector3 | undefined;
  /** grips – układ, który skręca razem z kierownicą; origin – jego położenie przy prostej kierownicy */
  pose(lean: THREE.Object3D, grips: THREE.Object3D, origin: THREE.Vector3, posture: Posture): void;
}

/** Ułożenie zawodnika; pominięte pole = spokojna jazda na wprost. Opisy pól jazdy w stance.ts. */
export interface Posture {
  lean?: number;
  deep?: number;
  hang?: number;
  tuck?: number;
  gaze?: number;
  leg?: number;
  /** jak daleko w przód sięga prowadzona noga, 1 = przeciętnie */
  stride?: number;
  elbow?: number;
  bob?: number;
  /** po zderzeniu wychył tułowia i motocykla [rad], + w prawo */
  sway?: number;
  roll?: number;
  /** ruszanie spod taśmy, launch.ts */
  crouch?: number;
  legs?: readonly Leg[];
}

/** Skleja części stroju w jedną siatkę: rysuje się raz, a nie siedem razy, także do mapy cieni. */
function fuseSuit(scene: THREE.Object3D) {
  const parts: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) parts.push(o);
  });
  const first = parts[0]!;
  const geometry = mergeGeometries(
    parts.map((p) => {
      const g = p.geometry.clone();
      const piece = PIECES.indexOf((p.material as THREE.Material).name);
      g.setAttribute('piece', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(piece), 1));
      return g;
    }),
  );
  if (!geometry) throw new Error('Części stroju mają różne atrybuty');
  geometry.morphTargetsRelative = first.geometry.morphTargetsRelative;
  const suit = new THREE.SkinnedMesh(geometry, first.material);
  suit.morphTargetDictionary = first.morphTargetDictionary;
  suit.morphTargetInfluences = first.morphTargetInfluences;
  suit.bind(first.skeleton, first.bindMatrix);
  first.parent!.add(suit);
  for (const p of parts) p.removeFromParent();
}

/** Kask, gogle i pasek: nazwy części ze scripts/rider.py, współrzędne od środka kasku (+z przód). */
function helmetFinish(helmet: THREE.Color, suit: Suit) {
  const ink = new THREE.Color(0.02, 0.02, 0.022);
  const main = new THREE.Color(suit.main);
  const accent = new THREE.Color(suit.accent).multiplyScalar(0.9);
  const shiny = (grime: number): Finish => ({ color: helmet, metal: 0, rough: 0.27, grime, livery: 1 });
  return (name: string, _x: number, y: number, z: number): Finish => {
    const grime = 0.12 + 0.2 * THREE.MathUtils.smoothstep(z, 0.02, 0.2);
    const shell = (color: THREE.Color, rough = 0.27): Finish => ({ color, metal: 0, rough, grime });
    const goggles = y > -0.034 && y < 0.0635; // ramka i pasek są z tego samego materiału co przód skorupy
    if (name === 'skorupa' || name === 'smuga') return shiny(grime);
    if (name === 'pasek') return shell(main, 0.9);
    if (name === 'szyba') return { color: new THREE.Color(0.2, 0.2, 0.23), metal: 0.9, rough: 0.1, grime: 0.06 };
    if (name === 'front') return goggles ? shell(z > 0.06 ? ink : accent, 0.6) : shiny(grime);
    // reszta jest czarna; szczeliny przed ustami znikają pod kratką malowaną niżej
    return y < -0.04 && y > -0.088 && z > 0.12 ? shiny(grime) : shell(ink, 0.75);
  };
}

/** Malowanie skorupy: kolor pola w biegu, pas przez środek, skrzydła po bokach i kratka przed ustami. */
const helmetPaint = (helmet: THREE.Color, suit: Suit): Painted => ({
  key: 'kask',
  uniforms: {
    shellColor: { value: helmet },
    stripeColor: { value: new THREE.Color(suit.main) },
    edgeColor: { value: new THREE.Color(suit.accent).multiplyScalar(0.9) },
  },
  declare: 'uniform vec3 shellColor, stripeColor, edgeColor;',
  code: `
    float around = atan(abs(vAt.x), vAt.z), ax = abs(vAt.x), h = vAt.y;
    float soft = length(fwidth(vAt)) + 0.0003;
    c = shellColor;
    // skrzydło z boku: od gogli ku tyłowi, coraz szersze
    float wing = max(abs(h + 0.052 - (around - 1.0) * 0.035) - 0.006 - 0.012 * (around - 1.0), (0.95 - around) * 0.1);
    c = mix(c, edgeColor, 1.0 - smoothstep(0.0, soft, wing - 0.003));
    c = mix(c, stripeColor, 1.0 - smoothstep(0.0, soft, wing));
    if (h > 0.03) {
      c = mix(c, edgeColor, 1.0 - smoothstep(0.0, soft, ax - 0.021));
      c = mix(c, stripeColor, 1.0 - smoothstep(0.0, soft, ax - 0.018));
    }
    // kratka wlotu powietrza
    float vent = max(ax - 0.036 - (h + 0.066) * 0.2, abs(h + 0.066) - 0.017);
    if (vAt.z > 0.12 && vent < 0.0) c = vec3(0.012) + 0.05 * step(0.72, fract(h * 130.0));`,
});

/** Kości, z których czytane są punkty ragdolla; głowę zastępuje środek kasku. */
const JOINT_BONE: Record<Exclude<Joint, 'head'>, string> = {
  pelvis: 'pelvis', chest: 'neck_01',
  shoulderL: 'upperarm_l', shoulderR: 'upperarm_r', elbowL: 'lowerarm_l', elbowR: 'lowerarm_r',
  handL: 'hand_l', handR: 'hand_r', hipL: 'thigh_l', hipR: 'thigh_r',
  kneeL: 'calf_l', kneeR: 'calf_r', footL: 'foot_l', footR: 'foot_r',
};

export function createRider({ color: helmetColor, suit, env, paintScale, shade }: Look): Rider {
  const root = new THREE.Group();
  const color = new THREE.Color(helmetColor);

  const helmet = new THREE.Group();
  helmet.visible = false;
  root.add(helmet);

  const bones = new Map<string, THREE.Object3D>();
  const shaped: THREE.Mesh[] = []; // kurtka i spodnie z kształtami z symulacji
  const rest = new Map<THREE.Object3D, THREE.Quaternion>();
  let body: THREE.Object3D | undefined;
  let seatX = 0;
  let seatY = 0;
  let seatZ = 0;
  let last: Pose | undefined; // stawy z ostatniej klatki na siodle: stąd startuje ragdoll
  let doll: Ragdoll | undefined;
  // gdzie kask siedzi względem kości głowy
  const helmetOffset = new THREE.Vector3();
  const helmetTurn = new THREE.Quaternion();
  const headRest = new THREE.Quaternion(); // głowa patrząca prosto przed siebie, w układzie motocykla
  load()
    .then((scene) => {
      body = clone(scene);
      body.rotation.y = Math.PI / 2; // model patrzy w +z
      body.scale.setScalar(SCALE);
      body.traverse((o) => {
        if (o instanceof THREE.SkinnedMesh) {
          const cloth = suitMaterial(color, suit, paintScale);
          shade?.receive(cloth);
          o.material = cloth;
          o.frustumCulled = false; // sfera obcinania pochodzi z pozy spoczynkowej
          if (o.morphTargetDictionary && 'skret' in o.morphTargetDictionary) shaped.push(o);
        }
        if (o instanceof THREE.Bone) {
          bones.set(o.name, o);
          rest.set(o, o.quaternion.clone());
        }
      });
      // miednica ląduje nad siodłem
      body.updateMatrixWorld(true);
      const pelvis = bones.get('pelvis')!.getWorldPosition(new THREE.Vector3());
      body.position.copy(PELVIS).sub(pelvis);
      seatX = body.position.x;
      seatY = body.position.y;
      seatZ = body.position.z;
      // kask jedzie osobno: stawiamy go na głowie po ułożeniu pozy
      const shell = body.getObjectByName('kask')!;
      const lacquer = gearMaterial(env, null, helmetPaint(color, suit));
      shade?.receive(lacquer);
      const painted = fuse(shell.getObjectByName('skorupa_kasku')!, helmetFinish(color, suit), lacquer);
      painted.geometry.userData.own = true; // reszta geometrii jest wspólna dla wszystkich
      shell.rotation.y = Math.PI / 2;
      shell.scale.setScalar(SCALE);
      helmet.add(shell);
      root.add(body);
      root.updateWorldMatrix(true, true);
      headRest.copy(worldQ(root).invert().multiply(worldQ(bone('Head'))));
    })
    .catch((e) => console.error('Nie udało się wczytać modelu zawodnika', e));

  const bone = (name: string) => bones.get(name)!;
  /*
   * Położenia czytamy wprost z macierzy świata: poza sama je odświeża, zanim się przydadzą. Wbudowane
   * getWorldPosition i localToWorld liczą za każdym razem od nowa wszystkich rodziców, a tu pytań są setki.
   */
  const worldPos = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  const [placed, scaled] = [new THREE.Vector3(), new THREE.Vector3()];
  const worldQ = (o: THREE.Object3D) => {
    const q = new THREE.Quaternion();
    o.matrixWorld.decompose(placed, q, scaled);
    return q;
  };
  const toWorld = (o: THREE.Object3D, v: THREE.Vector3) => v.applyMatrix4(o.matrixWorld);
  const inverse = new THREE.Matrix4();
  const toLocal = (o: THREE.Object3D, v: THREE.Vector3) => v.applyMatrix4(inverse.copy(o.matrixWorld).invert());

  /** Obrót kości o kwaternion podany w układzie świata; `below`: od razu odśwież wszystko, co z niej wyrasta. */
  const turn = (o: THREE.Object3D, q: THREE.Quaternion, below = true) => {
    const world = worldQ(o);
    const parent = worldQ(o.parent!);
    o.quaternion.copy(parent.invert().multiply(q).multiply(world));
    o.updateWorldMatrix(false, below);
  };

  const aim = (o: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) => {
    const from = worldPos(child).sub(worldPos(o)).normalize();
    const to = target.clone().sub(worldPos(o)).normalize();
    turn(o, new THREE.Quaternion().setFromUnitVectors(from, to));
  };

  /** Dwie kości sięgające do celu; pole wskazuje, w którą stronę wygina się staw. */
  const reach = (a: string, b: string, c: string, target: THREE.Vector3, pole: THREE.Vector3) => {
    const [upper, lower, end] = [bone(a), bone(b), bone(c)];
    const start = worldPos(upper);
    const l1 = start.distanceTo(worldPos(lower));
    const l2 = worldPos(lower).distanceTo(worldPos(end));
    const dir = target.clone().sub(start);
    const d = Math.min(dir.length(), (l1 + l2) * 0.999);
    dir.normalize();
    const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    const cos = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const joint = start
      .addScaledVector(dir, cos * l1)
      .addScaledVector(side, Math.sqrt(1 - cos * cos) * l1);
    aim(upper, lower, joint);
    aim(lower, end, target);
  };

  /**
   * W łuku skręcona kierownica odsuwa lewą manetkę dalej, niż sięga ręka. Bark idzie wtedy za nią,
   * a gdy to za mało, skręca się za nim tułów; ręka zostaje lekko ugięta.
   */
  const lend = (s: 'l' | 'r', grip: THREE.Vector3) => {
    const [upper, lower, hand] = [bone(`upperarm_${s}`), bone(`lowerarm_${s}`), bone(`hand_${s}`)];
    const arm = 0.975 * (worldPos(upper).distanceTo(worldPos(lower)) + worldPos(lower).distanceTo(worldPos(hand)));
    for (const [name, share, limit] of LEND) {
      const joint = bone(name === 'clavicle' ? `clavicle_${s}` : name);
      const shoulder = worldPos(upper);
      const way = grip.clone().sub(shoulder);
      const lack = way.length() - arm;
      if (lack <= 0) return;
      const axis = shoulder.sub(worldPos(joint)).cross(way.normalize()); // długość: o ile bark zbliża się na radian
      const angle = Math.min(limit, (share * lack) / axis.length());
      turn(joint, new THREE.Quaternion().setFromAxisAngle(axis.normalize(), angle));
    }
  };

  /** Dłoń zamyka się na manetce: knykcie do przodu, palce zgięte, kciuk od spodu. */
  const hold = (s: 'l' | 'r', z: number, grips: THREE.Object3D) => {
    const frame = worldQ(grips);
    const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(frame).normalize();
    const hand = bone(`hand_${s}`);
    const at = (name: string) => worldPos(bone(`${name}_${s}`));
    const front = dir(1, -0.25, -0.1 * z);
    const up = dir(0, 1, 0);
    const flat = (v: THREE.Vector3) => v.addScaledVector(front, -v.dot(front)).normalize();
    aim(hand, bone(`middle_01_${s}`), worldPos(hand).add(front));
    const inward = flat(dir(0, 0, -z));
    turn(hand, new THREE.Quaternion().setFromUnitVectors(flat(at('index_01').sub(at('pinky_01'))), inward));
    const axis = inward.clone();
    if (axis.clone().cross(front).dot(up) > 0) axis.negate();
    for (const finger of ['index', 'middle', 'ring', 'pinky'])
      for (const [joint, angle] of CURL)
        turn(bone(`${finger}_${joint}_${s}`), new THREE.Quaternion().setFromAxisAngle(axis, angle));
    const fist = at('index_01').add(at('middle_01')).add(at('ring_01')).add(at('pinky_01')).multiplyScalar(0.25)
      .addScaledVector(up, -0.028).addScaledVector(front, -0.006);
    const thumb = (side: number, down: number, back: number) =>
      fist.clone().addScaledVector(inward, side).addScaledVector(up, -down).addScaledVector(front, -back);
    aim(bone(`thumb_01_${s}`), bone(`thumb_02_${s}`), thumb(0.038, 0.011, 0.011));
    aim(bone(`thumb_02_${s}`), bone(`thumb_03_${s}`), thumb(0.013, 0.032, 0));
  };

  function remember() {
    last = {} as Pose;
    for (const joint of JOINTS)
      last[joint] = worldPos(joint === 'head' ? helmet : bone(JOINT_BONE[joint]));
    const back = worldQ(bone('Head')).invert();
    helmetOffset.copy(last.head).sub(worldPos(bone('Head'))).applyQuaternion(back);
    helmetTurn.copy(back).multiply(worldQ(helmet));
  }

  /** Układa szkielet według punktów ragdolla. */
  function follow(p: Pose) {
    for (const [o, q] of rest) o.quaternion.copy(q);
    root.updateWorldMatrix(true, true);
    const v = (j: Joint) => new THREE.Vector3(p[j].x, p[j].y, p[j].z);
    // miednica: obrót całego ciała z bioder i tułowia, potem przesunięcie
    const basis = (right: THREE.Vector3, up: THREE.Vector3) => {
      const y = up.normalize();
      const x = right.addScaledVector(y, -right.dot(y)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
    };
    const now = basis(worldPos(bone('thigh_r')).sub(worldPos(bone('thigh_l'))), worldPos(bone('neck_01')).sub(worldPos(bone('pelvis'))));
    turn(bone('pelvis'), basis(v('hipR').sub(v('hipL')), v('chest').sub(v('pelvis'))).multiply(now.invert()));
    body!.position.add(v('pelvis').sub(worldPos(bone('pelvis'))).applyQuaternion(worldQ(root).invert()));
    body!.updateWorldMatrix(false, true);
    aim(bone('spine_01'), bone('neck_01'), v('chest'));
    aim(bone('neck_01'), bone('Head'), v('head'));
    const right = v('hipR').sub(v('hipL')).add(v('shoulderR')).sub(v('shoulderL')).normalize();
    const front = v('chest').sub(v('pelvis')).normalize().cross(right);
    /**
     * Górna kość kończyny dostaje nie tylko kierunek, ale i skręt: kolano i łokieć muszą się
     * zginać w tę stronę, w którą zgina się siatka, inaczej strój łamie się w stawie.
     */
    const limb = (upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, middle: THREE.Vector3, tip: THREE.Vector3, flex: THREE.Vector3) => {
      const was = worldPos(lower).sub(worldPos(upper)).normalize();
      const now = middle.clone().sub(worldPos(upper)).normalize();
      turn(upper, basis(flex, now.clone()).multiply(basis(front.clone(), was.clone()).invert()));
      aim(upper, lower, middle);
      aim(lower, end, tip);
    };
    for (const [s, side] of [['l', 'L'], ['r', 'R']] as const) {
      const [elbow, hand, knee, foot] = [v(`elbow${side}`), v(`hand${side}`), v(`knee${side}`), v(`foot${side}`)];
      // łokieć: płaszczyzna faktycznego zgięcia; przy prostej ręce przeważa naturalna
      const arm = elbow.clone().sub(v(`shoulder${side}`)).normalize();
      const fore = hand.clone().sub(elbow).normalize();
      const bent = fore.addScaledVector(arm, -fore.dot(arm));
      const natural = right.clone().cross(arm).addScaledVector(front, Math.abs(arm.dot(right)));
      limb(bone(`upperarm_${s}`), bone(`lowerarm_${s}`), bone(`hand_${s}`), elbow, hand, bent.addScaledVector(natural, 0.3));
      // rzepka w przód uda
      const kneecap = right.clone().cross(knee.clone().sub(v(`hip${side}`)).normalize());
      limb(bone(`thigh_${s}`), bone(`calf_${s}`), bone(`foot_${s}`), knee, foot, kneecap);
    }
    const head = worldQ(bone('Head'));
    helmet.position.copy(toLocal(root.parent!, helmetOffset.clone().applyQuaternion(head).add(worldPos(bone('Head')))));
    helmet.quaternion.copy(worldQ(root).invert().multiply(head).multiply(helmetTurn));
  }

  return {
    root,
    hips() {
      const at = doll?.points.pelvis ?? last?.pelvis;
      return at && new THREE.Vector3().copy(at);
    },
    crash(dt, vx, vz, wall) {
      if (!body || !last) return;
      if (!doll) {
        for (const mesh of shaped) {
          mesh.morphTargetInfluences![mesh.morphTargetDictionary!.prosto!] = 1;
          mesh.morphTargetInfluences![mesh.morphTargetDictionary!.skret!] = 0;
        }
        const speed = Math.hypot(vx, vz) || 1;
        const hips = last.pelvis.y;
        const start = last;
        // im wyżej punkt, tym szybciej leci: zawodnik przewraca się przez kierownicę
        doll = createRagdoll(start, (joint) => {
          const high = start[joint].y - hips;
          const over = 1 + 4 * high / speed;
          return { x: vx * 0.9 * over, y: 1.8 + 3 * high, z: vz * 0.9 * over };
        }, wall);
      }
      doll.step(dt);
      follow(doll.points);
    },
    pose(lean, grips, origin, p) {
      if (!body) return;
      const { lean: tilt = 0, deep: t = 0, hang = 0, tuck = 0, gaze = 0, leg = 0, stride = 1, elbow = 0 } = p;
      const { bob = 0, sway = 0, roll = 0, crouch = 0, legs } = p;
      for (const [o, q] of rest) o.quaternion.copy(q);
      doll = undefined;
      for (const mesh of shaped) {
        mesh.morphTargetInfluences![mesh.morphTargetDictionary!.prosto!] = 1 - t;
        mesh.morphTargetInfluences![mesh.morphTargetDictionary!.skret!] = t;
      }
      body.position.x = seatX + 0.07 * crouch; // przy ruszaniu zawodnik przesuwa się do przodu
      body.position.z = seatZ - 0.06 * hang - 0.08 * sway; // biodra kontrują tułów
      body.position.y = seatY + bob - 0.015 * t; // w złożeniu pochylony tułów unosi pośladki
      lean.updateWorldMatrix(true, true);
      const frame = worldQ(lean);
      const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(frame);
      const axes = [dir(0, 0, 1), dir(1, 0, 0), dir(0, 1, 0)] as const;
      const spin = new THREE.Quaternion();
      // kręgosłup: jeden złożony obrót na kość; ręce i głowa, które z niego wyrastają, odświeżają się raz na końcu
      for (const [name, bend, share, side, dive, knock] of SPINE) {
        // w łuku tułów kładzie się do środka bardziej niż motocykl, a barki idą za wzrokiem;
        // przy ruszaniu pierś schodzi nad kierownicę, a po zderzeniu tułów leci osobno
        const angles = [bend - tuck * share - dive * crouch, knock * sway - hang * side, 0.45 * gaze * share];
        const q = new THREE.Quaternion();
        angles.forEach((angle, i) => q.premultiply(spin.setFromAxisAngle(axes[i]!, angle)));
        bone(name).updateWorldMatrix(false, false);
        turn(bone(name), q, false);
      }
      bone('pelvis').updateWorldMatrix(false, true);
      const grip = (z: number) => toWorld(grips, new THREE.Vector3(GRIP.x, GRIP.y, GRIP.z * z).sub(origin));
      lend('l', grip(-1));
      lend('r', grip(1));
      // kask trzyma się blisko pionu, z lekkim przechyłem w łuk, i patrzy tam, gdzie zawodnik jedzie
      helmet.rotation.set(0.68 * tilt + 0.3 * sway - 0.5 * roll, gaze, -0.12);
      const facing = frame.clone().multiply(helmet.quaternion).multiply(headRest);
      const nod = facing.clone().multiply(worldQ(bone('Head')).invert()); // o tyle głowa musi się obrócić
      turn(bone('neck_01'), new THREE.Quaternion().slerp(nod, 0.5 + 0.3 * t));
      turn(bone('Head'), facing.multiply(worldQ(bone('Head')).invert()));

      const ground = lean.parent!;
      const heading = worldQ(ground);
      // lewa strona motocykla to −z
      for (const [s, z] of [['l', -1], ['r', 1]] as const) {
        const foot = toWorld(lean, new THREE.Vector3(PEG.x, PEG.y, PEG.z * z));
        // kolana po obu stronach zbiornika, mniej więcej nad stopami
        const knee = dir(1, 0.6, s === 'r' ? 0.02 + 0.3 * t : -0.02);
        const out = s === 'l' ? leg : 0;
        if (out > 0) {
          // stalowy but sunie po torze obok i przed siodłem
          const hip = toLocal(ground, worldPos(bone('thigh_l')));
          const slide = toWorld(ground, new THREE.Vector3(hip.x + 0.5 * stride, 0.1, hip.z - 0.2));
          foot.lerp(slide, out);
          knee.lerp(dir(1, 0.6, -0.3), out);
        }
        const trail = legs?.[s === 'l' ? 0 : 1];
        if (trail && trail.k > 0) {
          // ruszanie: stopy za zawodnikiem, tuż nad torem, czubki w dół
          const hip = toLocal(ground, worldPos(bone(`thigh_${s}`)));
          foot.lerp(toWorld(ground, new THREE.Vector3(hip.x - trail.back, trail.height, trail.out * z)), trail.k);
          knee.lerp(dir(1, -0.2, 0.25 * z), trail.k);
        }
        reach(`thigh_${s}`, `calf_${s}`, `foot_${s}`, foot, knee);
        // stopy prosto do przodu; wysunięta lewa ustawia się wzdłuż toru
        const toe = dir(1, -0.28, 0);
        if (out > 0) toe.lerp(new THREE.Vector3(1, -0.28, -0.12).applyQuaternion(heading), out);
        if (trail) toe.lerp(dir(0.25, -1, 0), 0.8 * trail.k);
        aim(bone(`foot_${s}`), bone(`ball_${s}`), worldPos(bone(`foot_${s}`)).add(toe));
        const bend = dir(-0.3, -0.4, z * (1 + 0.4 * t + 0.8 * crouch));
        // prawy łokieć wychodzi w łuku w bok, na wysokość barku: poziomo względem toru, nie motocykla
        if (s === 'r') bend.lerp(new THREE.Vector3(-0.3, 0.4 * elbow - 0.85, 1.2).applyQuaternion(heading), t);
        reach(`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, grip(z), bend);
        hold(s, z, grips);
      }
      // środek kasku leży wzdłuż osi głowy, więc przy przechyle głowa z niego nie ucieka
      const up = new THREE.Vector3(0, 0.065, 0).applyQuaternion(worldQ(bone('Head')));
      helmet.position.copy(toLocal(lean, worldPos(bone('Head')).add(up))).x += 0.015;
      helmet.visible = true;
      lean.updateWorldMatrix(true, true);
      remember();
    },
  };
}
