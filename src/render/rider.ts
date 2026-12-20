import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Pattern, Suit } from '../ui/riders';
import { createHelmet } from './helmet';
import { suitAtlas } from './livery';

/**
 * Zawodnik: „Universal Base Characters” (Quaternius, CC0), samo ciało. Poza jest liczona w kodzie
 * z punktów styku z motocyklem. Współrzędne jak w motocyklu: +x przód, +y góra, +z prawa strona.
 */
let source: Promise<THREE.Group> | undefined;
const load = () =>
  (source ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/rider.glb`).then((g) => g.scene));

const SCALE = 0.94;
const PELVIS = new THREE.Vector3(-0.33, 0.79, 0); // pośladki dotykają siodła
const PEG = new THREE.Vector3(-0.04, 0.46, 0.2); // kostka nad podnóżkiem, strona prawa
const GRIP = new THREE.Vector3(0.29, 1.07, 0.36); // nadgarstek za manetką, strona prawa
// pochylenie tułowia w przód (ujemne) i uniesienie głowy, radiany wokół osi z motocykla
const BEND: [string, number][] = [
  ['pelvis', -0.15], ['spine_01', -0.22], ['spine_02', -0.2], ['spine_03', -0.12],
  ['neck_01', 0.3], ['Head', 0.25],
];

const PATTERNS: Pattern[] = ['sleeves', 'halves', 'chevron', 'stripes'];

export interface Rider {
  root: THREE.Group;
  /** grips – układ, który skręca razem z kierownicą; origin – jego położenie przy prostej kierownicy */
  pose(lean: THREE.Object3D, grips: THREE.Object3D, origin: THREE.Vector3, turn: number): void;
}

/**
 * Strój liczy shader z pozycji w pozie spoczynkowej (+y góra, +z przód, +x lewa strona),
 * więc wzory mają ostre krawędzie i nie potrzeba tekstur. Atrybut part mówi, która część
 * ciała to jest: tułów, dłonie i stopy, ręce.
 */
function dress(mesh: THREE.SkinnedMesh, helmet: THREE.Color, suit: Suit) {
  const g = mesh.geometry.clone();
  const joints = g.getAttribute('skinIndex');
  const weights = g.getAttribute('skinWeight');
  const groups = [/spine|pelvis/, /hand|thumb|index|middle|ring|pinky|foot|ball/, /upperarm|lowerarm/];
  const part = new Float32Array(joints.count * 3);
  for (let i = 0; i < joints.count; i++) {
    for (let k = 0; k < 4; k++) {
      const bone = mesh.skeleton.bones[joints.getComponent(i, k)]!.name;
      groups.forEach((r, j) => r.test(bone) && (part[i * 3 + j]! += weights.getComponent(i, k)));
    }
  }
  g.setAttribute('part', new THREE.BufferAttribute(part, 3));
  mesh.geometry = g;

  const material = new THREE.MeshLambertMaterial();
  const atlas = suitAtlas({ color: `#${helmet.getHexString()}`, suit });
  const vest = new THREE.Color(suit.main);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      mainColor: { value: new THREE.Color(suit.main) },
      accentColor: { value: new THREE.Color(suit.accent) },
      vestColor: { value: vest },
      pattern: { value: PATTERNS.indexOf(suit.pattern) },
      atlas: { value: atlas },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 part; varying vec3 vPart; varying vec3 vBind; varying float vBack; varying float vSide;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = part; vBind = position; vBack = -normal.z; vSide = normal.x * sign(position.x);');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 mainColor, accentColor, vestColor; uniform int pattern; uniform sampler2D atlas;
        varying vec3 vPart; varying vec3 vBind; varying float vBack; varying float vSide;
        // nadruk z komórki atlasu nałożony na tkaninę
        vec3 print(vec3 base, vec2 cell, vec2 uv) {
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return base;
          vec4 t = texture2D(atlas, (cell + uv) * 0.5);
          return mix(base, t.rgb, t.a);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `float x = vBind.x, y = vBind.y, ax = abs(vBind.x);
        bool arm = vPart.z > 0.5, extremity = vPart.y > 0.5, torso = vPart.x > 0.5;
        bool leg = !arm && !extremity && y < 0.96;
        bool accent = pattern == 0 ? arm
          : pattern == 1 ? x > 0.0
          : pattern == 2 ? fract((y + ax * 0.9) * 4.0) < 0.3
          : fract((y + x) * 7.0) < 0.35;
        vec3 cloth = accent ? accentColor : mainColor;
        // karczek, lampasy i mankiety jak w kewlarach
        if (y > 1.41 && ax < 0.27) cloth = accentColor;
        if (!arm && !extremity && vSide > 0.86) cloth = accentColor;
        if (arm && ax > 0.63) cloth = vec3(0.01);
        // ochraniacze na łokciach i kolanach
        if (arm && abs(ax - 0.45) < 0.055) cloth = abs(ax - 0.45) > 0.04 ? accentColor : vec3(0.015);
        if (leg && vBack < 0.1 && abs(y - 0.52) < 0.065) cloth = abs(y - 0.52) > 0.048 ? accentColor : vec3(0.015);
        if (leg && vBack < -0.35) cloth = print(cloth, vec2(0.0, 0.0), vec2((ax - 0.11) / 0.085 + 0.5, (y - 0.57) / 0.34));
        if (arm && ax > 0.25 && ax < 0.37) cloth = print(cloth, vec2(1.0, 0.0), vec2((ax - 0.25) / 0.12, (y - 1.40) / 0.12));
        // plastron w barwach zawodnika, z numerem i sponsorami
        if (torso && y > 1.04 && y < 1.49 && ax < 0.185) {
          cloth = ax > 0.165 || y < 1.075 ? vec3(0.015) : vestColor;
          if (vBack > 0.2) cloth = print(cloth, vec2(0.0, 1.0), vec2(0.5 - x / 0.29, (y - 1.13) / 0.29));
          if (vBack < -0.2) cloth = print(cloth, vec2(1.0, 1.0), vec2(0.5 + x / 0.31, (y - 1.11) / 0.31));
        }
        // stójka, rękawice i wysokie buty
        if (y > 1.50 && ax < 0.1) cloth = vec3(0.015);
        if (!arm && y < 0.37) cloth = y > 0.34 ? accentColor : vec3(0.012);
        if (extremity) cloth = vec3(0.006);
        // stalowy but na lewej nodze
        if (extremity && x > 0.0 && y < 0.035) cloth = vec3(0.35);
        diffuseColor.rgb = cloth;`,
      );
  };
  mesh.material = material;
  mesh.frustumCulled = false; // sfera obcinania pochodzi z pozy spoczynkowej
}

export function createRider(helmetColor: string, suit: Suit): Rider {
  const root = new THREE.Group();
  const color = new THREE.Color(helmetColor);

  const helmet = createHelmet(color);
  helmet.visible = false;
  root.add(helmet);

  const bones = new Map<string, THREE.Object3D>();
  const rest = new Map<THREE.Object3D, THREE.Quaternion>();
  let body: THREE.Object3D | undefined;
  let seatY = 0;
  let seatZ = 0;
  load()
    .then((scene) => {
      body = clone(scene);
      body.rotation.y = Math.PI / 2; // model patrzy w +z
      body.scale.setScalar(SCALE);
      body.traverse((o) => {
        if (o instanceof THREE.SkinnedMesh) dress(o, color, suit);
        if (o instanceof THREE.Bone) {
          bones.set(o.name, o);
          rest.set(o, o.quaternion.clone());
        }
      });
      // miednica ląduje nad siodłem
      body.updateMatrixWorld(true);
      const pelvis = bones.get('pelvis')!.getWorldPosition(new THREE.Vector3());
      body.position.copy(PELVIS).sub(pelvis);
      seatY = body.position.y;
      seatZ = body.position.z;
      // głowa mieści się w kasku w każdej pozie, a i tak nigdy jej nie widać
      bones.get('Head')!.scale.setScalar(0.7);
      root.add(body);
    })
    .catch((e) => console.error('Nie udało się wczytać modelu zawodnika', e));

  const bone = (name: string) => bones.get(name)!;
  const worldPos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

  /** Obrót kości o kwaternion podany w układzie świata. */
  const turn = (o: THREE.Object3D, q: THREE.Quaternion) => {
    const world = o.getWorldQuaternion(new THREE.Quaternion());
    const parent = o.parent!.getWorldQuaternion(new THREE.Quaternion());
    o.quaternion.copy(parent.invert().multiply(q).multiply(world));
    o.updateWorldMatrix(false, true);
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

  return {
    root,
    pose(lean, grips, origin, turnLean) {
      if (!body) return;
      for (const [o, q] of rest) o.quaternion.copy(q);
      // 0 na prostej, 1 w pełnym złożeniu; skręt jest zawsze w lewo
      const t = THREE.MathUtils.smoothstep(turnLean, 0.1, 0.5);
      body.position.z = seatZ + 0.06 * t;
      body.position.y = seatY - 0.025 * t; // w złożeniu pochylony tułów unosi pośladki
      lean.updateWorldMatrix(true, true);
      const frame = lean.getWorldQuaternion(new THREE.Quaternion());
      const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(frame);
      const rotate = (name: string, axis: THREE.Vector3, angle: number) =>
        turn(bone(name), new THREE.Quaternion().setFromAxisAngle(axis, angle));
      const across = dir(0, 0, 1).normalize();
      const along = dir(1, 0, 0).normalize();
      for (const [name, angle] of BEND) rotate(name, across, angle);
      // w łuku tułów schodzi niżej, a plecy i głowa prostują się względem motocykla
      rotate('spine_01', across, -0.12 * t);
      rotate('neck_01', across, 0.12 * t);
      rotate('spine_01', along, 0.25 * turnLean * t);
      rotate('neck_01', along, 0.35 * turnLean * t);

      const ground = lean.parent!;
      const heading = ground.getWorldQuaternion(new THREE.Quaternion());
      // lewa strona motocykla to −z
      for (const [s, z] of [['l', -1], ['r', 1]] as const) {
        const foot = lean.localToWorld(new THREE.Vector3(PEG.x, PEG.y, PEG.z * z));
        // kolana po obu stronach zbiornika, mniej więcej nad stopami
        const knee = dir(1, 0.6, 0.02 * z);
        const out = s === 'l' ? t : 0;
        if (out > 0) {
          // stalowy but sunie po torze obok i przed siodłem
          const hip = ground.worldToLocal(worldPos(bone('thigh_l')));
          const slide = ground.localToWorld(new THREE.Vector3(hip.x + 0.55, 0.1, hip.z - 0.3));
          foot.lerp(slide, out);
          knee.lerp(dir(0.7, 0.8, -0.6), out);
        }
        reach(`thigh_${s}`, `calf_${s}`, `foot_${s}`, foot, knee);
        // stopy prosto do przodu; wysunięta lewa ustawia się wzdłuż toru
        const toe = dir(1, -0.28, 0);
        if (out > 0) toe.lerp(new THREE.Vector3(1, -0.28, -0.12).applyQuaternion(heading), out);
        aim(bone(`foot_${s}`), bone(`ball_${s}`), worldPos(bone(`foot_${s}`)).add(toe));
        const grip = grips.localToWorld(new THREE.Vector3(GRIP.x, GRIP.y, GRIP.z * z).sub(origin));
        reach(`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, grip, dir(-0.3, -0.4 + 0.3 * t, z * (1 + t)));
      }
      // środek kasku leży wzdłuż osi głowy, więc przy przechyle głowa z niego nie ucieka
      const up = new THREE.Vector3(0, 0.065, 0).applyQuaternion(bone('Head').getWorldQuaternion(new THREE.Quaternion()));
      helmet.position.copy(lean.worldToLocal(worldPos(bone('Head')).add(up))).x += 0.015;
      // głowa patrzy w łuk: trochę w dół, a w złożeniu trzyma się bliżej pionu
      helmet.rotation.set(0.6 * turnLean * t, 0, -0.12);
      helmet.visible = true;
    },
  };
}
