import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

/**
 * Ludzie wokół toru z tego samego ciała co zawodnicy („Universal Base Characters”, CC0).
 * Przestrzeń modelu: +y góra, +z przód, +x lewa strona.
 */
export const enum Zone {
  Skin,
  Top,
  Legs,
  Shoes,
  Hair,
  Eyes,
}

export type Pose = 'stand' | 'sit' | 'sitFolded' | 'rise' | 'cheer';

const cache = new Map<string, Promise<THREE.Group>>();
const load = (file: string) => {
  let model = cache.get(file);
  if (!model) {
    model = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${file}`).then((g) => dressed(g.scene));
    cache.set(file, model);
  }
  return model;
};

/** Przypisuje wierzchołkom strefy ubioru i odsuwa tkaninę od skóry. Robione raz na model. */
function dressed(scene: THREE.Group) {
  scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    const g = o.geometry;
    const pos = g.getAttribute('position');
    const joints = g.getAttribute('skinIndex');
    const weights = g.getAttribute('skinWeight');
    g.computeBoundingBox();
    const top = g.boundingBox!.max.y;
    const zone = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      let main = 0;
      for (let k = 1; k < 4; k++) if (weights.getComponent(i, k) > weights.getComponent(i, main)) main = k;
      const bone = o.skeleton.bones[joints.getComponent(i, main)]!.name;
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      let part = Zone.Skin;
      if (/foot|ball/.test(bone)) part = Zone.Shoes;
      else if (/thigh|calf|pelvis/.test(bone)) part = Zone.Legs;
      else if (/spine|clavicle|upperarm|lowerarm/.test(bone)) part = Zone.Top;
      else if (/head/i.test(bone)) {
        if (y > top - 0.065 || (z < 0 && y > top - 0.17)) part = Zone.Hair;
        else if (z > 0.06 && Math.abs(y - (top - 0.115)) < 0.012 && Math.abs(Math.abs(x) - 0.033) < 0.017) part = Zone.Eyes;
      }
      zone[i] = part;
    }
    drape(g, zone);
    g.setAttribute('zone', new THREE.BufferAttribute(zone, 1));
  });
  return scene;
}

const THICKNESS: Record<number, number> = { [Zone.Top]: 0.022, [Zone.Legs]: 0.032, [Zone.Shoes]: 0.014, [Zone.Hair]: 0.014 };

/** Ubranie: wygładza rzeźbę mięśni pod tkaniną i odsuwa ją od ciała. */
function drape(g: THREE.BufferGeometry, zone: Float32Array) {
  const pos = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  // wierzchołki rozdzielone na szwach muszą ruszać się razem
  const ids = new Map<string, number>();
  const id = Array.from({ length: pos.count }, (_, i) => {
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key)!;
  });
  let points = Array.from({ length: ids.size }, () => new THREE.Vector3());
  const out = Array.from({ length: ids.size }, () => new THREE.Vector3());
  const near = Array.from({ length: ids.size }, () => new Set<number>());
  const part = new Uint8Array(ids.size);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    points[id[i]!]!.fromBufferAttribute(pos, i);
    out[id[i]!]!.add(v.fromBufferAttribute(normal, i));
    part[id[i]!] = zone[i]!;
  }
  const index = g.getIndex()!;
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => id[index.getX(t + k)]!) as [number, number, number];
    near[a]!.add(b).add(c);
    near[b]!.add(a).add(c);
    near[c]!.add(a).add(b);
  }
  // rzadka siatka po wygładzaniu by się zapadła, więc dostaje tylko grubość
  const rounds = pos.count > 3000 ? 8 : 0;
  for (let round = 0; round < rounds; round++) {
    points = points.map((p, n) => {
      if (part[n] !== Zone.Top && part[n] !== Zone.Legs) return p;
      const mean = new THREE.Vector3();
      for (const m of near[n]!) mean.add(points[m]!);
      return p.clone().lerp(mean.divideScalar(near[n]!.size), 0.5);
    });
  }
  out.forEach((n) => n.normalize());
  const moved = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const n = id[i]!;
    v.copy(points[n]!).addScaledVector(out[n]!, THICKNESS[part[n]!] ?? 0).toArray(moved, i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(moved, 3));
  g.computeVertexNormals();
}

const worldPos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

/** Obraca kość tak, żeby jej dziecko znalazło się w kierunku `to`. */
function aim(body: THREE.Object3D, name: string, child: string, to: [number, number, number]) {
  const bone = body.getObjectByName(name)!;
  const from = worldPos(body.getObjectByName(child)!).sub(worldPos(bone)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(from, new THREE.Vector3(...to).normalize());
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parent.invert().multiply(q).multiply(world));
  bone.updateWorldMatrix(false, true);
}

function strike(body: THREE.Object3D, pose: Pose) {
  body.updateMatrixWorld(true);
  const sitting = pose === 'sit' || pose === 'sitFolded';
  for (const [s, x] of [['l', 1], ['r', -1]] as const) {
    if (sitting) {
      aim(body, `thigh_${s}`, `calf_${s}`, [0.14 * x, -0.04, 1]);
      aim(body, `calf_${s}`, `foot_${s}`, [0, -1, 0.1]);
      aim(body, `foot_${s}`, `ball_${s}`, [0.1 * x, -0.35, 1]);
    } else if (pose === 'rise') {
      // wstaje: kolana jeszcze ugięte
      aim(body, `thigh_${s}`, `calf_${s}`, [0.1 * x, -0.72, 0.7]);
      aim(body, `calf_${s}`, `foot_${s}`, [0, -1, -0.18]);
    } else {
      aim(body, `thigh_${s}`, `calf_${s}`, [0.07 * x, -1, 0]);
      aim(body, `calf_${s}`, `foot_${s}`, [0.02 * x, -1, -0.02]);
    }
    const arm: [[number, number, number], [number, number, number]] =
      pose === 'cheer'
        ? [[0.55 * x, 0.8, 0.1], [0.05 * x, 1, 0.15]]
        : pose === 'rise'
          ? [[0.3 * x, -0.35, 0.9], [0.1 * x, 0.35, 1]]
          : pose === 'sit'
          ? [[0.16 * x, -1, 0.2], [-0.2 * x, -0.45, 1]]
          : pose === 'sitFolded'
            ? [[0.2 * x, -1, 0.25], [-1 * x, 0.05 + 0.1 * x, 0.5]]
            : [[0.17 * x, -1, 0], [0.06 * x, -1, 0.12]];
    aim(body, `upperarm_${s}`, `lowerarm_${s}`, arm[0]);
    aim(body, `lowerarm_${s}`, `hand_${s}`, arm[1]);
  }
  body.updateMatrixWorld(true);
}

const skinned = (body: THREE.Object3D) => {
  let found: THREE.SkinnedMesh | undefined;
  body.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) found = o;
  });
  return found!;
};

/** Skóruje lekki model w danej pozie; zwraca wierzchołki i położenia miednicy oraz stóp. */
async function freeze(pose: Pose, file: string) {
  const body = clone(await load(file));
  strike(body, pose);
  const mesh = skinned(body);
  mesh.skeleton.update();
  const geometry = mesh.geometry.clone();
  const pos = geometry.getAttribute('position');
  const out = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    mesh.applyBoneTransform(i, v);
    v.applyMatrix4(mesh.matrixWorld).toArray(out, i * 3);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geometry.deleteAttribute('skinIndex');
  geometry.deleteAttribute('skinWeight');
  geometry.computeVertexNormals();
  const pelvis = worldPos(body.getObjectByName('pelvis')!);
  const feet = worldPos(body.getObjectByName('foot_l')!).add(worldPos(body.getObjectByName('foot_r')!)).multiplyScalar(0.5);
  return { geometry, pelvis, feet };
}

/**
 * Kibic do instancji: siedzi (miednica w (0, 0, 0)), a w atrybutach `mid*` i `up*` ma tę samą siatkę
 * w trakcie wstawania i z rękami w górze. Stopy we wszystkich pozach stoją w tym samym miejscu.
 */
export async function risingFan(pose: Pose, light: boolean): Promise<THREE.BufferGeometry> {
  const file = light ? 'fan-low.glb' : 'fan.glb';
  const sit = await freeze(pose, file);
  const soles = sit.feet.clone().sub(sit.pelvis);
  sit.geometry.translate(-sit.pelvis.x, -sit.pelvis.y, -sit.pelvis.z);
  for (const [name, next] of [['mid', 'rise'], ['up', 'cheer']] as const) {
    const key = await freeze(next, file);
    key.geometry.translate(soles.x - key.feet.x, soles.y - key.feet.y, soles.z - key.feet.z);
    sit.geometry.setAttribute(`${name}Position`, key.geometry.getAttribute('position'));
    sit.geometry.setAttribute(`${name}Normal`, key.geometry.getAttribute('normal'));
  }
  return sit.geometry;
}

export interface Outfit {
  top: number;
  legs: number;
  hair: number;
  skin: number;
  /** kamizelka na tułowiu w tym kolorze, z pasem odblaskowym */
  vest?: number;
}

/** Pełny model z kośćmi, stojący, przodem do +x. */
export async function standingPerson(outfit: Outfit, light = false) {
  const body = clone(await load(light ? 'fan.glb' : 'rider.glb'));
  strike(body, 'stand');
  const mesh = skinned(body);
  const geometry = mesh.geometry.clone();
  const pos = geometry.getAttribute('position');
  const zone = geometry.getAttribute('zone');
  const colors = new Float32Array(pos.count * 3);
  const palette = [outfit.skin, outfit.top, outfit.legs, 0x141414, outfit.hair, 0x22150f].map((c) => new THREE.Color(c));
  const vest = new THREE.Color(outfit.vest ?? outfit.top);
  const stripe = new THREE.Color(0xdfe3e6);
  const belt = new THREE.Color(0x0c0c0e);
  for (let i = 0; i < pos.count; i++) {
    const part = zone.getX(i);
    const y = pos.getY(i);
    let color = palette[part]!;
    if (outfit.vest !== undefined && part === Zone.Top && Math.abs(pos.getX(i)) < 0.19 && y < 1.5) {
      color = Math.abs(y - 1.17) < 0.028 ? stripe : vest;
    }
    // pas na biodrach oddziela kurtkę od spodni
    if ((part === Zone.Top || part === Zone.Legs) && Math.abs(y - 1.0) < 0.022) color = belt;
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  mesh.geometry = geometry;
  mesh.material = new THREE.MeshLambertMaterial({ vertexColors: true });
  mesh.frustumCulled = false;
  const root = new THREE.Group();
  body.rotation.y = Math.PI / 2;
  root.add(body);
  return { root, body };
}
