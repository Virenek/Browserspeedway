import * as THREE from 'three';
import type { State } from '../sim/types';
import { risingFan, type Pose } from './figure';
import { box, pick } from './parts';

const SHIRTS = [0xd9d9d9, 0x2b3a67, 0xa23b3b, 0x3f6b45, 0xd0a63c, 0x222222, 0x6e7b8b, 0xc96a2a, 0x4d6fa8, 0x7a2f4a];
const TROUSERS = [0x2b3447, 0x1f2023, 0x4a4f57, 0x6b5b45, 0x35507a];
const HAIR = [0x1c130d, 0x4a2f1c, 0x8a6a3c, 0x111111, 0x9a9a9a, 0x6b3a20];
const SKIN = [0xe2b08c, 0xc98f6b, 0xf0c4a4, 0xb97f5c, 0x8d5c40];
const SEAT = 0.5; // wysokość ławki nad stopniem

/**
 * Kolor każdej strefy ubioru bierze się z atrybutów instancji, więc każdy kibic jest inny.
 * `rise` (0 siedzi, 1 stoi) płynnie przeprowadza siatkę przez trzy pozy.
 */
function fanMaterial() {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float zone, rise; attribute vec4 outfit; varying vec3 vCloth;
        attribute vec3 midPosition, midNormal, upPosition, upNormal;
        // kolor spakowany w jedną liczbę (0xRRGGBB), bo karta daje tylko 16 atrybutów
        vec3 unpack(float c) {
          vec3 srgb = vec3(floor(c / 65536.0), mod(floor(c / 256.0), 256.0), mod(c, 256.0)) / 255.0;
          return pow(srgb, vec3(2.2));
        }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float toMid = clamp(rise * 2.0, 0.0, 1.0), toUp = clamp(rise * 2.0 - 1.0, 0.0, 1.0);
        vec3 objectNormal = normalize(mix(mix(normal, midNormal, toMid), upNormal, toUp));`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = mix(mix(position, midPosition, toMid), upPosition, toUp);
        vCloth = zone < 0.5 ? unpack(outfit.w) : zone < 1.5 ? unpack(outfit.x) : zone < 2.5 ? unpack(outfit.y)
          : zone < 3.5 ? vec3(0.008) : zone < 4.5 ? unpack(outfit.z) : vec3(0.015, 0.008, 0.005);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCloth;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vCloth;');
  };
  return material;
}

interface Fan {
  at: THREE.Vector3;
  size: number;
  turn: number;
  phase: number;
  outfit: number[]; // top, legs, hair, skin jako 0xRRGGBB
}

export interface Place {
  at: THREE.Vector3;
  turn: number;
}

/** Grupa kibiców w tej samej pozie siedzącej. */
interface Block {
  fans: Fan[];
  mesh: THREE.InstancedMesh;
  /** postęp wstawania każdego kibica, 0..1, liniowo w czasie */
  level: Float32Array;
  rise: THREE.InstancedBufferAttribute;
}

const axis = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();

function place(fan: Fan, lift: number) {
  position.copy(fan.at).y += lift;
  return matrix.compose(position, q.setFromAxisAngle(axis, fan.turn), scale.setScalar(fan.size));
}

function block(pose: Pose, fans: Fan[], material: THREE.Material, light: boolean): Block {
  const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), material, fans.length);
  mesh.frustumCulled = false;
  mesh.visible = false; // do czasu wczytania modelu
  const rise = new THREE.InstancedBufferAttribute(new Float32Array(fans.length), 1);
  rise.setUsage(THREE.DynamicDrawUsage);
  fans.forEach((fan, n) => mesh.setMatrixAt(n, place(fan, 0)));
  risingFan(pose, light)
    .then((geometry) => {
      const outfits = Float32Array.from(fans.flatMap((fan) => fan.outfit));
      geometry.setAttribute('outfit', new THREE.InstancedBufferAttribute(outfits, 4));
      geometry.setAttribute('rise', rise);
      mesh.geometry = geometry;
      mesh.visible = true;
    })
    .catch((e) => console.error('Nie udało się wczytać modelu kibica', e));
  return { fans, mesh, level: new Float32Array(fans.length), rise };
}

/** `share`: jaka część kibiców przychodzi (na słabszym sprzęcie trybuny są rzadsze) */
export function createCrowd(light: boolean, share: number) {
  const group = new THREE.Group();
  const blocks: Block[] = [];
  const material = fanMaterial();

  function fans(stand: THREE.Group, length: number, rows: number) {
    const perRow = Math.floor(length / 0.85);
    const places: Place[] = [];
    for (let row = 0; row < rows; row++) {
      // ławka wzdłuż rzędu
      box(stand, 0x2f5d9e, [length, 0.08, 0.42], 0, 0.9 + row * 0.9 + SEAT - 0.13, row * 1.6 + 0.25);
      for (let i = 0; i < perRow; i++) {
        if (Math.random() < 0.22) continue;
        const x = -length / 2 + i * 0.85 + 0.4 + (Math.random() - 0.5) * 0.2;
        // twarzą do toru (-z)
        places.push({ at: new THREE.Vector3(x, 0.9 + row * 0.9 + SEAT, row * 1.6 + 0.2), turn: Math.PI });
      }
    }
    seat(stand, places);
  }

  /** Sadza po jednym kibicu w każdym miejscu; `turn` to kierunek twarzy. */
  function seat(parent: THREE.Group, places: Place[]) {
    const poses: Pose[] = ['sit', 'sitFolded'];
    const seated: Fan[][] = poses.map(() => []);
    for (const { at, turn } of places) {
      if (Math.random() > share) continue;
      pick(seated).push({
        at,
        size: 0.9 + Math.random() * 0.12,
        turn: turn + (Math.random() - 0.5) * 0.35,
        phase: Math.random() * Math.PI * 2,
        outfit: [SHIRTS, TROUSERS, HAIR, SKIN].map((list) => pick(list)),
      });
    }
    seated.forEach((list, k) => {
      const group = block(poses[k]!, list, material, light || places.length > 1600);
      parent.add(group.mesh);
      blocks.push(group);
    });
  }

  /** Lokalnie: rzędy rosną w +z, przód patrzy w -z. */
  function stand(length: number, x: number, z: number, turn: number, roof: boolean, ROWS = 7) {
    const s = new THREE.Group();
    s.position.set(x, 0, z);
    s.rotation.y = turn;
    group.add(s);
    for (let row = 0; row < ROWS; row++) {
      box(s, row % 2 ? 0x8a8d93 : 0xa3a6ac, [length, 0.9, 1.6], 0, 0.45 + row * 0.9, row * 1.6);
    }
    box(s, 0x2f5d9e, [length, 1, 0.15], 0, 0.5, -0.9); // barierka
    // z tyłu: zadaszone mają pełną ścianę, otwarte tylko słupy i barierkę
    if (roof) box(s, 0x70747c, [length, ROWS * 0.9 + 1, 0.3], 0, (ROWS * 0.9 + 1) / 2, ROWS * 1.6 - 0.6);
    else {
      box(s, 0x3a4150, [length, 0.12, 0.12], 0, ROWS * 0.9 + 0.9, ROWS * 1.6 - 0.8);
      for (let px = -length / 2; px <= length / 2; px += 4) box(s, 0x3a4150, [0.15, ROWS * 0.9 + 0.9, 0.15], px, (ROWS * 0.9 + 0.9) / 2, ROWS * 1.6 - 0.8);
    }
    // schody między sektorami
    for (let sx = -length / 2 + 10; sx < length / 2 - 4; sx += 20) {
      for (let row = 0; row < ROWS; row++) box(s, 0xd8c24a, [1, 0.04, 1.6], sx, 0.93 + row * 0.9, row * 1.6);
    }
    fans(s, length, ROWS);
    if (!roof) return;
    const top = ROWS * 0.9 + 3;
    box(s, 0x3a4150, [length + 2, 0.3, ROWS * 1.6 + 1], 0, top, ROWS * 0.8);
    box(s, 0xc22f2f, [length + 2, 0.6, 0.2], 0, top, -0.6);
    for (let i = 0; i <= 6; i++) {
      box(s, 0x3a4150, [0.25, top, 0.25], -length / 2 + (i * length) / 6, top / 2, ROWS * 1.6);
    }
  }

  let time = 0;
  let mood = 0.15;
  return {
    group,
    stand,
    seat,
    update(state: State, dt: number) {
      time += dt;
      const excited =
        state.phase === 'finished' ||
        (state.phase === 'racing' && (state.time - state.tapeUpAt < 5 || state.bikes.some((b) => b.lapTimes.length >= 3)));
      mood += ((excited ? 1 : 0.15) - mood) * Math.min(1, dt * 2);
      for (const { fans, mesh, level, rise } of blocks) {
        let changed = false;
        fans.forEach((fan, n) => {
          // podrywa się tylko ta część kibiców, którą akurat poniosło
          const wanted = Math.sin(time * (0.5 + (fan.phase % 1) * 0.4) + fan.phase) - 1.15 + mood > 0;
          const was = level[n]!;
          if (!wanted && was === 0) return;
          changed = true;
          // każdy wstaje we własnym tempie, siada wolniej, niż wstaje
          const pace = 0.85 + (fan.phase % 0.5);
          const now = wanted ? Math.min(1, was + (dt / 0.9) * pace) : Math.max(0, was - (dt / 1.3) * pace);
          level[n] = now;
          const eased = now * now * (3 - 2 * now);
          rise.array[n] = eased;
          // na stojąco lekkie bujanie na palcach
          mesh.setMatrixAt(n, place(fan, Math.max(0, eased * 4 - 3) * (1 - Math.cos(time * 5 + fan.phase)) * 0.015));
        });
        if (changed) rise.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
