import * as THREE from 'three';
import { createRagdoll, JOINTS, type Joint, type Pose, type Ragdoll, type Wall } from './ragdoll';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Leg } from './launch';
import type { Pattern, Suit } from '../ui/riders';
import { DIRT, fuse, gearMaterial, NOISE, type Finish, type Painted } from './gear';
import { inkOn, suitAtlas } from './livery';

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

const PATTERNS: Pattern[] = ['sleeves', 'halves', 'chevron', 'stripes'];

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

const PIECES = ['kurtka', 'spodnie', 'rekawice', 'czern', 'szary', 'metal', 'biel']; // części stroju w modelu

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

/**
 * Cały strój maluje shader z pozycji w pozie spoczynkowej (+y góra, +z przód, +x lewa strona),
 * więc panele mają ostre krawędzie, nie potrzeba tekstur i każdy zawodnik ma własne barwy.
 */
function suitMaterial(helmet: THREE.Color, suit: Suit) {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, shadowSide: THREE.BackSide });
  material.name = 'stroj';
  const atlas = suitAtlas({ color: `#${helmet.getHexString()}`, suit });
  material.userData.atlas = atlas; // podgląd w Profilu zwalnia ją po przemalowaniu
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      mainColor: { value: new THREE.Color(suit.main) },
      accentColor: { value: new THREE.Color(suit.accent).multiplyScalar(0.9) },
      panelColor: { value: new THREE.Color(inkOn(suit.main)).multiplyScalar(0.8) },
      dirt: { value: DIRT },
      pattern: { value: PATTERNS.indexOf(suit.pattern) },
      atlas: { value: atlas },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float piece; varying float vPiece; varying vec3 vBind; varying vec3 vBindNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position; vBindNormal = normal; vPiece = piece;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 mainColor, accentColor, panelColor, dirt; uniform int pattern; uniform sampler2D atlas;
        varying float vPiece; varying vec3 vBind; varying vec3 vBindNormal;
        ${NOISE}
        vec3 cloth;        // kolor tkaniny
        float grain;       // rozmiar piksela na tkaninie [m]
        float seams = 0.0; // jak blisko szwu
        // d to odległość od krawędzi w metrach, ujemna w środku; krawędź wygładza się na jeden piksel
        float inside(float d) { return clamp(0.5 - d / (grain + 0.0004), 0.0, 1.0); }
        void panel(vec3 color, float d) { cloth = mix(cloth, color, inside(d)); }
        void seam(float d) { seams = max(seams, 1.0 - smoothstep(0.0012, 0.0032 + grain, abs(d))); }
        // panel obszyty szwem
        void sewn(vec3 color, float d) { panel(color, d); seam(d); }
        // nadruk z komórki atlasu
        void print(vec2 cell, vec2 uv, float visible) {
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return;
          vec4 t = texture2D(atlas, (cell + uv) * 0.5);
          cloth = mix(cloth, t.rgb * 0.85, t.a * visible);
        }
        // 1 w środku stawu, 0 dalej niż r
        float joint(float v, float c, float r) { float d = (v - c) / r; return max(0.0, 1.0 - d * d); }
        // odległość od ukośnych pasów o podziałce k i szerokości w (0–1)
        float bands(float v, float k, float w) { return (abs(fract(v * k) - 0.5 * w) - 0.5 * w) / k; }`,
      )
      .replace(
        '#include <color_fragment>',
        `float x = vBind.x, y = vBind.y, z = vBind.z, ax = abs(vBind.x);
        vec3 n = normalize(vBindNormal);
        grain = length(fwidth(vBind));
        int part = int(vPiece + 0.5);
        bool legs = part == 1;
        float side = n.x * sign(x); // + na zewnątrz
        vec3 dark = vec3(0.02), guard = mix(mainColor, dark, 0.72);
        float shade = 1.0;   // zagłębienia, do których nie dochodzi światło nieba
        float mud = 0.12;
        float folds = 0.0;
        // na kurtce 0 to tułów, 1 to rękaw; fałdy przechodzą między nimi płynnie
        float sleeve = part == 0 ? smoothstep(0.15, 0.25, ax) : 0.0;
        cloth = dark;
        if (part < 2) {
          cloth = mainColor;
          if (pattern == 1) panel(accentColor, -x);
          if (legs) {
            // siedzenie i krok z ciemnej, mocniejszej tkaniny
            if (n.z < 0.0) sewn(mix(mainColor, dark, 0.7), max(abs(y - 0.895) - 0.095, max(ax - 0.13, (n.z + 0.25) * 0.1)));
            // lampas zwęża się ku kolanu, a na kolanie jest pikowany ochraniacz
            sewn(accentColor, max((0.80 + 0.10 * smoothstep(0.95, 0.55, y) - side) * 0.06, y - 0.96));
            if (n.z > 0.0) {
              float pad = max(max(abs(y - 0.545) - 0.095, abs(ax - 0.11) - 0.062), (0.2 - n.z) * 0.06);
              sewn(guard, pad);
              if (pad < 0.0) seams = max(seams, 0.7 * smoothstep(0.75, 1.0, abs(sin(y * 210.0))) * (1.0 - smoothstep(0.004, 0.012, grain)));
              print(vec2(0.0, 0.0), vec2((ax - 0.11) / 0.085 + 0.5, (y - 0.645) / 0.26), step(0.35, n.z));
            }
            folds = max(max(joint(y, 0.56, 0.20), joint(y, 0.90, 0.14)), joint(y, 0.36, 0.13));
            shade = 1.0 - 0.45 * smoothstep(0.1, 0.8, -side) * smoothstep(0.45, 0.85, y) - 0.35 * smoothstep(0.99, 1.05, y);
            mud = 0.05 + 0.24 * smoothstep(0.62, 0.28, y) + 0.06 * step(n.z, -0.3);
          } else {
            // szewrony i pasy tylko na kurtce: na biodrach łamały sylwetkę w kanciaste plamy
            if (pattern == 2) panel(accentColor, max(bands(y + ax * 0.9, 4.0, 0.3), 1.1 - y));
            if (pattern == 3) panel(accentColor, bands(y + x, 7.0, 0.35));
            bool arm = ax > 0.215 || (ax > 0.17 && y > 1.40);
            if (arm) {
              // rękaw: góra w drugim kolorze z pasem głównego od karku, spód w głównym, czarny mankiet
              cloth = accentColor;
              if (ax > 0.24) sewn(mainColor, y - 1.4475);
              panel(mainColor, max((abs(n.z) - 0.34) * 0.05, -n.y));
              seam(max((abs(n.z) - 0.34) * 0.05, -n.y));
              sewn(mainColor, 0.60 - ax);
              sewn(dark, 0.655 - ax);
              // łokieć z ciemną wstawką
              sewn(guard, max(max(abs(ax - 0.463) - 0.058, abs(y - 1.45) - 0.05), (n.z + 0.25) * 0.05));
              if (ax > 0.25 && ax < 0.37) print(vec2(1.0, 0.0), vec2(x > 0.0 ? (0.37 - ax) / 0.12 : (ax - 0.25) / 0.12, (y - 1.40) / 0.12), 1.0);
              shade = 1.0 - 0.45 * smoothstep(0.2, 0.9, -n.y) * smoothstep(0.42, 0.2, ax);
            } else {
              float yoke = 1.44 - ax * 0.25;
              panel(mainColor * 0.7, y - 1.045);
              seam(y - 1.045);
              panel(dark, (0.82 - abs(n.x)) * 0.08);
              sewn(accentColor, abs(y - 1.1375) - 0.0125);
              sewn(accentColor, yoke - y);
              // pas z barku schodzi na kark
              panel(mainColor, max(max((abs(n.z) - 0.34) * 0.05, 0.3 - n.y), 0.07 - ax));
              sewn(panelColor, max(max(1.153 - y, y - yoke + 0.03), ax - 0.125));
              float front = step(0.2, n.z), back = step(0.2, -n.z);
              if (ax < 0.125 && y > 1.15) {
                print(vec2(0.0, 1.0), vec2(0.5 - x / 0.25, (y - 1.15) / 0.26), back);
                print(vec2(1.0, 1.0), vec2(0.5 + x / 0.24, (y - 1.15) / 0.24), front);
              }
              panel(dark, 1.53 - y);
              shade = 1.0 - 0.45 * smoothstep(0.5, 0.95, side) * smoothstep(1.2, 1.38, y) - 0.3 * smoothstep(1.49, 1.54, y);
            }
            folds = mix(max(joint(y, 1.09, 0.14), 0.25), max(joint(ax, 0.46, 0.17), joint(ax, 0.22, 0.12)), sleeve);
            mud = 0.07 + 0.06 * step(0.3, n.z);
          }
        } else if (part == 2) {
          // rękawica: ciemne wnętrze dłoni, wstawka na kostkach i mankiet
          cloth = mainColor * 0.8;
          panel(accentColor, max(abs(ax - 0.787) - 0.011, (0.35 - n.y) * 0.04));
          panel(dark, (n.y + 0.15) * 0.04);
          sewn(accentColor * 0.85, ax - 0.715);
          mud = 0.16;
        } else if (part == 3) {
          // but z grubej skóry, wyżej ochraniacz pleców i paski
          if (y < 0.42) mud = 0.10 + 0.4 * smoothstep(0.09, -0.03, y);
        } else if (part == 4) {
          cloth = vec3(0.035);
          panel(vec3(0.16), (0.8 - side) * 0.05); // pasek, a na zewnątrz stalowa klamra
          mud = 0.2;
        } else if (part == 5) {
          cloth = vec3(0.24);
          mud = 0.45;
        } else {
          cloth = vec3(0.035);
          shade = 0.8;
        }
        // fałdy układają się w poprzek nogawki i rękawa
        vec3 along = part == 0 ? mix(vec3(9.0, 24.0, 11.0), vec3(26.0, 10.0, 11.0), sleeve) : vec3(9.0, 26.0, 11.0);
        // liczone od barku: tam zmienia się kierunek fałd i wzór nie może się rozjechać
        vec3 from = part == 0 ? vec3(ax - 0.2, y - 1.45, z) : vBind;
        float crease = abs(gearNoise(from * along + vec3(40.0, 40.0 + z * 9.0, 40.0 + from.y * 6.0)) * 2.0 - 1.0);
        float weave = gearNoise(vBind * 85.0);
        float soft = part < 2 ? 1.0 - smoothstep(0.006, 0.02, grain) : 0.0;
        float relief = (crease * (0.0042 + 0.0062 * folds) - seams * 0.0012) * soft;
        cloth *= shade * (1.0 + (part < 2 ? (crease - 0.45) * (0.16 + 0.26 * folds) : 0.0)) * (1.0 - 0.55 * seams);
        // kurz osiada wszędzie po trochu, przyschnięte grudki tylko miejscami
        float dust = mud * (0.4 + 0.8 * smoothstep(0.55, 0.95, weave * 0.6 + crease * 0.4));
        vec3 powder = mix(dirt, vec3(dot(dirt, vec3(0.333))), 0.4); // suchy pył jest bledszy niż szlaka na torze
        diffuseColor.rgb = mix(cloth, powder * (1.25 + 0.4 * weave), dust);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `// fałdy łapią światło: normalna odchylona o nachylenie, jak w mapie wypukłości
        vec3 across = dFdx(-vViewPosition), down = dFdy(-vViewPosition);
        vec3 r1 = cross(down, normal), r2 = cross(normal, across);
        float area = dot(across, r1);
        normal = normalize(abs(area) * normal - sign(area) * (dFdx(relief) * r1 + dFdy(relief) * r2));`,
      );
  };
  material.customProgramCacheKey = () => 'stroj';
  return material;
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

export function createRider(helmetColor: string, suit: Suit, env?: THREE.Texture): Rider {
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
          o.material = suitMaterial(color, suit);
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
      const painted = fuse(shell.getObjectByName('skorupa_kasku')!, helmetFinish(color, suit), gearMaterial(env, null, helmetPaint(color, suit)));
      painted.geometry.userData.own = true; // reszta geometrii jest wspólna dla wszystkich
      shell.rotation.y = Math.PI / 2;
      shell.scale.setScalar(SCALE);
      helmet.add(shell);
      root.add(body);
      headRest.copy(worldQ(root).invert().multiply(worldQ(bone('Head'))));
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

  const worldQ = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());

  function remember() {
    last = {} as Pose;
    for (const joint of JOINTS)
      last[joint] = worldPos(joint === 'head' ? helmet : bone(JOINT_BONE[joint]));
    const inverse = worldQ(bone('Head')).invert();
    helmetOffset.copy(last.head).sub(worldPos(bone('Head'))).applyQuaternion(inverse);
    helmetTurn.copy(inverse).multiply(worldQ(helmet));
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
    helmet.position.copy(root.parent!.worldToLocal(helmetOffset.clone().applyQuaternion(head).add(worldPos(bone('Head')))));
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
      const frame = lean.getWorldQuaternion(new THREE.Quaternion());
      const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(frame);
      const axes = [dir(0, 0, 1), dir(1, 0, 0), dir(0, 1, 0)] as const;
      const spin = new THREE.Quaternion();
      // kręgosłup: jeden złożony obrót na kość, bo każdy przelicza cały szkielet nad nią
      for (const [name, bend, share, side, dive, knock] of SPINE) {
        // w łuku tułów kładzie się do środka bardziej niż motocykl, a barki idą za wzrokiem;
        // przy ruszaniu pierś schodzi nad kierownicę, a po zderzeniu tułów leci osobno
        const angles = [bend - tuck * share - dive * crouch, knock * sway - hang * side, 0.45 * gaze * share];
        const q = new THREE.Quaternion();
        angles.forEach((angle, i) => q.premultiply(spin.setFromAxisAngle(axes[i]!, angle)));
        turn(bone(name), q);
      }
      // kask trzyma się blisko pionu, z lekkim przechyłem w łuk, i patrzy tam, gdzie zawodnik jedzie
      helmet.rotation.set(0.68 * tilt + 0.3 * sway - 0.5 * roll, gaze, -0.12);
      const facing = frame.clone().multiply(helmet.quaternion).multiply(headRest);
      const nod = facing.clone().multiply(worldQ(bone('Head')).invert()); // o tyle głowa musi się obrócić
      turn(bone('neck_01'), new THREE.Quaternion().slerp(nod, 0.5 + 0.3 * t));
      turn(bone('Head'), facing.multiply(worldQ(bone('Head')).invert()));

      const ground = lean.parent!;
      const heading = ground.getWorldQuaternion(new THREE.Quaternion());
      // lewa strona motocykla to −z
      for (const [s, z] of [['l', -1], ['r', 1]] as const) {
        const foot = lean.localToWorld(new THREE.Vector3(PEG.x, PEG.y, PEG.z * z));
        // kolana po obu stronach zbiornika, mniej więcej nad stopami
        const knee = dir(1, 0.6, s === 'r' ? 0.02 + 0.3 * t : -0.02);
        const out = s === 'l' ? leg : 0;
        if (out > 0) {
          // stalowy but sunie po torze obok i przed siodłem
          const hip = ground.worldToLocal(worldPos(bone('thigh_l')));
          const slide = ground.localToWorld(new THREE.Vector3(hip.x + 0.5 * stride, 0.1, hip.z - 0.2));
          foot.lerp(slide, out);
          knee.lerp(dir(1, 0.6, -0.3), out);
        }
        const trail = legs?.[s === 'l' ? 0 : 1];
        if (trail && trail.k > 0) {
          // ruszanie: stopy za zawodnikiem, tuż nad torem, czubki w dół
          const hip = ground.worldToLocal(worldPos(bone(`thigh_${s}`)));
          foot.lerp(ground.localToWorld(new THREE.Vector3(hip.x - trail.back, trail.height, trail.out * z)), trail.k);
          knee.lerp(dir(1, -0.2, 0.25 * z), trail.k);
        }
        reach(`thigh_${s}`, `calf_${s}`, `foot_${s}`, foot, knee);
        // stopy prosto do przodu; wysunięta lewa ustawia się wzdłuż toru
        const toe = dir(1, -0.28, 0);
        if (out > 0) toe.lerp(new THREE.Vector3(1, -0.28, -0.12).applyQuaternion(heading), out);
        if (trail) toe.lerp(dir(0.25, -1, 0), 0.8 * trail.k);
        aim(bone(`foot_${s}`), bone(`ball_${s}`), worldPos(bone(`foot_${s}`)).add(toe));
        const grip = grips.localToWorld(new THREE.Vector3(GRIP.x, GRIP.y, GRIP.z * z).sub(origin));
        const bend = dir(-0.3, -0.4, z * (1 + 0.4 * t + 0.8 * crouch));
        // prawy łokieć wychodzi w łuku w bok, na wysokość barku: poziomo względem toru, nie motocykla
        if (s === 'r') bend.lerp(new THREE.Vector3(-0.3, 0.4 * elbow - 0.85, 1.2).applyQuaternion(heading), t);
        reach(`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, grip, bend);
        hold(s, z, grips);
      }
      // środek kasku leży wzdłuż osi głowy, więc przy przechyle głowa z niego nie ucieka
      const up = new THREE.Vector3(0, 0.065, 0).applyQuaternion(bone('Head').getWorldQuaternion(new THREE.Quaternion()));
      helmet.position.copy(lean.worldToLocal(worldPos(bone('Head')).add(up))).x += 0.015;
      helmet.visible = true;
      lean.updateWorldMatrix(true, true);
      remember();
    },
  };
}
