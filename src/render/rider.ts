import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Pattern, Suit } from '../ui/riders';
import { inkOn, suitAtlas } from './livery';

/**
 * Zawodnik: szkielet z „Universal Base Characters” (Quaternius, CC0), strój i kask ze scripts/rider.py.
 * Poza jest liczona w kodzie z punktów styku z motocyklem. Współrzędne jak w motocyklu:
 * +x przód, +y góra, +z prawa strona.
 */
let source: Promise<THREE.Group> | undefined;
const load = () =>
  (source ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kit.glb`).then((g) => g.scene));

const SCALE = 0.94;
const PELVIS = new THREE.Vector3(-0.33, 0.79, 0); // pośladki dotykają siodła
const PEG = new THREE.Vector3(-0.04, 0.46, 0.2); // kostka nad podnóżkiem, strona prawa
const GRIP = new THREE.Vector3(0.233, 1.112, 0.36); // nadgarstek; dłoń zamyka się na manetce, strona prawa
const CURL = [['01', 0.85], ['02', 1.1], ['03', 0.8]] as const; // zgięcie kolejnych paliczków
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
 * Kurtkę i spodnie maluje shader z pozycji w pozie spoczynkowej (+y góra, +z przód, +x lewa strona),
 * więc panele mają ostre krawędzie, nie potrzeba tekstur i każdy zawodnik ma własne barwy.
 */
function cloth(legs: boolean, helmet: THREE.Color, suit: Suit) {
  const material = new THREE.MeshLambertMaterial();
  const atlas = suitAtlas({ color: `#${helmet.getHexString()}`, suit });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      mainColor: { value: new THREE.Color(suit.main) },
      accentColor: { value: new THREE.Color(suit.accent) },
      panelColor: { value: new THREE.Color(inkOn(suit.main)) },
      pattern: { value: PATTERNS.indexOf(suit.pattern) },
      atlas: { value: atlas },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind; varying vec3 vBindNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position; vBindNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 mainColor, accentColor, panelColor; uniform int pattern; uniform sampler2D atlas;
        varying vec3 vBind; varying vec3 vBindNormal;
        // nadruk z komórki atlasu nałożony na tkaninę
        vec3 print(vec3 base, vec2 cell, vec2 uv) {
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return base;
          vec4 t = texture2D(atlas, (cell + uv) * 0.5);
          return mix(base, t.rgb, t.a);
        }
        float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float noise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
            f.z);
        }
        // 1 w środku stawu, 0 dalej niż r
        float joint(float v, float c, float r) { float d = (v - c) / r; return max(0.0, 1.0 - d * d); }`,
      )
      .replace(
        '#include <color_fragment>',
        `float x = vBind.x, y = vBind.y, ax = abs(vBind.x);
        vec3 n = normalize(vBindNormal);
        bool legs = ${legs};
        bool arm = !legs && (ax > 0.215 || (ax > 0.17 && y > 1.40));
        // szewrony i pasy tylko na kurtce: na biodrach łamały sylwetkę w kanciaste plamy
        bool accent = pattern == 1 ? x > 0.0
          : pattern == 2 ? !legs && y > 1.1 && fract((y + ax * 0.9) * 4.0) < 0.3
          : pattern == 3 ? !legs && fract((y + x) * 7.0) < 0.35
          : false;
        vec3 cloth = accent ? accentColor : mainColor;
        float side = n.x * sign(x);
        if (legs) {
          // lampas na zewnętrznej stronie nogawki i ciemniejszy ochraniacz kolana
          if (y > 0.46 && y < 0.63 && n.z > 0.55) cloth *= 0.3;
          if (side > 0.86 && y < 0.96) cloth = vec3(0.82);
          if (side > 0.93 && y < 0.96) cloth = accentColor;
          if (n.z > 0.35) cloth = print(cloth, vec2(0.0, 0.0), vec2((ax - 0.11) / 0.085 + 0.5, (y - 0.57) / 0.34));
        } else {
          float yoke = 1.44 - ax * 0.25;
          if (y > yoke) cloth = accentColor;
          if (y > 1.15 && y < yoke - 0.03 && ax < 0.125) cloth = panelColor;
          if (y > 1.125 && y < 1.15) cloth = accentColor;
          if (abs(n.x) > 0.82) cloth = vec3(0.012);
          if (y < 1.045) cloth = mainColor * 0.7;
          if (y > 1.53) cloth = vec3(0.012);
          if (arm) {
            // rękaw: góra w drugim kolorze, spód w głównym, biała lamówka i czarny mankiet
            cloth = ax > 0.24 && y < 1.443 ? mainColor : accentColor;
            if (ax > 0.24 && abs(y - 1.453) < 0.007) cloth = vec3(0.82);
            if (ax > 0.60) cloth = mainColor;
            if (ax > 0.655) cloth = vec3(0.012);
            if (ax > 0.25 && ax < 0.37) cloth = print(cloth, vec2(1.0, 0.0), vec2(x > 0.0 ? (0.37 - ax) / 0.12 : (ax - 0.25) / 0.12, (y - 1.40) / 0.12));
          } else if (ax < 0.125 && y > 1.15) {
            if (n.z < -0.2) cloth = print(cloth, vec2(0.0, 1.0), vec2(0.5 - x / 0.25, (y - 1.15) / 0.26));
            if (n.z > 0.2) cloth = print(cloth, vec2(1.0, 1.0), vec2(0.5 + x / 0.24, (y - 1.15) / 0.24));
          }
        }
        // zagniecenia zbierają się w talii, łokciach i kolanach
        float folds = legs
          ? max(max(joint(y, 0.54, 0.17), joint(y, 0.90, 0.12)), joint(y, 0.35, 0.10))
          : max(joint(y, 1.07, 0.11), ax > 0.25 ? joint(ax, 0.46, 0.13) : 0.0);
        float crease = noise(vBind * vec3(22.0, 80.0, 22.0)) - 0.5;
        diffuseColor.rgb = cloth * (1.0 + crease * (0.12 + 0.5 * folds));`,
      );
  };
  material.customProgramCacheKey = () => (legs ? 'spodnie' : 'kurtka');
  return material;
}

/** Materiał części stroju i kasku według nazwy ze scripts/rider.py. */
function materialFor(name: string, helmet: THREE.Color, suit: Suit): THREE.Material {
  const light = helmet.r * 0.3 + helmet.g * 0.6 + helmet.b * 0.1 > 0.4;
  const shiny = (color: THREE.ColorRepresentation, shininess = 60) =>
    new THREE.MeshPhongMaterial({ color, shininess, specular: 0x555555, side: THREE.DoubleSide });
  const matte = (color: THREE.ColorRepresentation) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  switch (name) {
    case 'kurtka': return cloth(false, helmet, suit);
    case 'spodnie': return cloth(true, helmet, suit);
    case 'rekawice': return matte(suit.main);
    case 'biel': return matte(0xe9e9e6);
    case 'szary': return matte(0x55575c);
    case 'metal': return shiny(0x8d9096, 90);
    case 'skorupa': return shiny(helmet);
    case 'front': return shiny(light ? 0x17181c : 0xf2f2f2);
    case 'smuga': return shiny(suit.main);
    case 'pasek': return matte(suit.accent);
    case 'szyba': return new THREE.MeshPhongMaterial({ color: 0x1a2b3c, shininess: 160, specular: 0xaaccff });
    default: return matte(0x0e0e10);
  }
}

export function createRider(helmetColor: string, suit: Suit): Rider {
  const root = new THREE.Group();
  const color = new THREE.Color(helmetColor);

  const helmet = new THREE.Group();
  helmet.visible = false;
  root.add(helmet);

  const bones = new Map<string, THREE.Object3D>();
  const shaped: THREE.Mesh[] = []; // kurtka i spodnie z kształtami z symulacji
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
        if (o instanceof THREE.Mesh) {
          o.material = materialFor((o.material as THREE.Material).name, color, suit);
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
      seatY = body.position.y;
      seatZ = body.position.z;
      // kask jedzie osobno: stawiamy go na głowie po ułożeniu pozy
      const shell = body.getObjectByName('kask')!;
      shell.rotation.y = Math.PI / 2;
      shell.scale.setScalar(SCALE);
      helmet.add(shell);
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

  /** Dłoń zamyka się na manetce: knykcie do przodu, palce zgięte, kciuk od spodu. */
  const hold = (s: 'l' | 'r', z: number, grips: THREE.Object3D) => {
    const frame = grips.getWorldQuaternion(new THREE.Quaternion());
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

  return {
    root,
    pose(lean, grips, origin, turnLean) {
      if (!body) return;
      for (const [o, q] of rest) o.quaternion.copy(q);
      // 0 na prostej, 1 w pełnym złożeniu; skręt jest zawsze w lewo
      const t = THREE.MathUtils.smoothstep(turnLean, 0.1, 0.5);
      for (const mesh of shaped) {
        mesh.morphTargetInfluences![mesh.morphTargetDictionary!.prosto!] = 1 - t;
        mesh.morphTargetInfluences![mesh.morphTargetDictionary!.skret!] = t;
      }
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
        hold(s, z, grips);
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
