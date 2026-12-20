import * as THREE from 'three';
import type { State } from '../sim/types';
import { frozenFan, type Pose } from './figure';
import { box, pick } from './parts';

const SHIRTS = [0xd9d9d9, 0x2b3a67, 0xa23b3b, 0x3f6b45, 0xd0a63c, 0x222222, 0x6e7b8b, 0xc96a2a, 0x4d6fa8, 0x7a2f4a];
const TROUSERS = [0x2b3447, 0x1f2023, 0x4a4f57, 0x6b5b45, 0x35507a];
const HAIR = [0x1c130d, 0x4a2f1c, 0x8a6a3c, 0x111111, 0x9a9a9a, 0x6b3a20];
const SKIN = [0xe2b08c, 0xc98f6b, 0xf0c4a4, 0xb97f5c, 0x8d5c40];
const SEAT = 0.5; // wysokość ławki nad stopniem

/** Kolor każdej strefy ubioru bierze się z atrybutów instancji, więc każdy kibic jest inny. */
function fanMaterial() {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float zone; attribute vec3 top, legs, hair, skin; varying vec3 vCloth;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCloth = zone < 0.5 ? skin : zone < 1.5 ? top : zone < 2.5 ? legs : zone < 3.5 ? vec3(0.008)
          : zone < 4.5 ? hair : vec3(0.015, 0.008, 0.005);`,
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
  outfit: THREE.Color[]; // top, legs, hair, skin
}

/** Grupa kibiców w tej samej pozie siedzącej; ci sami ludzie mają też swoją kopię na stojąco. */
interface Block {
  fans: Fan[];
  sit: THREE.InstancedMesh;
  cheer: THREE.InstancedMesh;
  up: Uint8Array;
}

const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const axis = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();

function place(fan: Fan, lift: number) {
  position.copy(fan.at).y += lift;
  return matrix.compose(position, q.setFromAxisAngle(axis, fan.turn), scale.setScalar(fan.size));
}

function instances(pose: Pose, fans: Fan[], material: THREE.Material) {
  const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), material, fans.length);
  mesh.frustumCulled = false;
  mesh.visible = false; // do czasu wczytania modelu
  frozenFan(pose)
    .then((geometry) => {
      ['top', 'legs', 'hair', 'skin'].forEach((name, k) => {
        const data = new Float32Array(fans.length * 3);
        fans.forEach((fan, n) => fan.outfit[k]!.toArray(data, n * 3));
        geometry.setAttribute(name, new THREE.InstancedBufferAttribute(data, 3));
      });
      mesh.geometry = geometry;
      mesh.visible = true;
    })
    .catch((e) => console.error('Nie udało się wczytać modelu kibica', e));
  return mesh;
}

/** Trybuny z publicznością, która kibicuje: mocniej po starcie i na mecie. */
export function createCrowd() {
  const group = new THREE.Group();
  const blocks: Block[] = [];
  const material = fanMaterial();

  function fans(stand: THREE.Group, length: number, rows: number) {
    const perRow = Math.floor(length / 0.85);
    const poses: Pose[] = ['sit', 'sitFolded'];
    const seated: Fan[][] = poses.map(() => []);
    for (let row = 0; row < rows; row++) {
      // ławka wzdłuż rzędu
      box(stand, 0x2f5d9e, [length, 0.08, 0.42], 0, 0.9 + row * 0.9 + SEAT - 0.13, row * 1.6 + 0.25);
      for (let i = 0; i < perRow; i++) {
        if (Math.random() < 0.22) continue;
        const x = -length / 2 + i * 0.85 + 0.4 + (Math.random() - 0.5) * 0.2;
        pick(seated).push({
          at: new THREE.Vector3(x, 0.9 + row * 0.9 + SEAT, row * 1.6 + 0.2),
          size: 0.9 + Math.random() * 0.12,
          turn: Math.PI + (Math.random() - 0.5) * 0.35, // twarzą do toru (-z)
          phase: Math.random() * Math.PI * 2,
          outfit: [SHIRTS, TROUSERS, HAIR, SKIN].map((list) => new THREE.Color(pick(list))),
        });
      }
    }
    seated.forEach((list, k) => {
      const block: Block = {
        fans: list,
        sit: instances(poses[k]!, list, material),
        cheer: instances('cheer', list, material),
        up: new Uint8Array(list.length),
      };
      list.forEach((fan, n) => {
        block.sit.setMatrixAt(n, place(fan, 0));
        block.cheer.setMatrixAt(n, hidden);
      });
      stand.add(block.sit, block.cheer);
      blocks.push(block);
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
    update(state: State, dt: number) {
      time += dt;
      const excited =
        state.phase === 'finished' ||
        (state.phase === 'racing' && (state.time - state.tapeUpAt < 5 || state.bikes.some((b) => b.lapTimes.length >= 3)));
      mood += ((excited ? 1 : 0.15) - mood) * Math.min(1, dt * 2);
      for (const block of blocks) {
        let changed = false;
        block.fans.forEach((fan, n) => {
          // podrywa się tylko ta część kibiców, którą akurat poniosło
          const wave = Math.sin(time * (1.3 + (fan.phase % 1)) + fan.phase) - 1.15 + mood;
          const up = wave > 0 ? 1 : 0;
          if (!up && !block.up[n]) return;
          changed = true;
          block.up[n] = up;
          const hop = up * Math.abs(Math.sin(time * 9 + fan.phase)) * 0.09;
          block.sit.setMatrixAt(n, up ? hidden : place(fan, 0));
          block.cheer.setMatrixAt(n, up ? place(fan, 0.3 + hop) : hidden);
        });
        if (changed) block.sit.instanceMatrix.needsUpdate = block.cheer.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
