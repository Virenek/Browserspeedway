import * as THREE from 'three';
import type { Config } from '../sim/config';
import { FIELDS } from '../sim/sim';
import { innerRadius } from '../sim/track';
import type { State } from '../sim/types';

const X = -0.15; // płaszczyzna taśmy
const DOWN = 1.1; // wysokość górnej linki na wózku
const UP = 2.9;
const STRANDS = [0, -0.14, -0.28];
const LAMP_Y = 3.4;

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });
const glow = (color: number) => new THREE.MeshBasicMaterial({ color });

function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
const box = (parent: THREE.Object3D, color: number, size: [number, number, number], x: number, y: number, z: number) =>
  add(parent, new THREE.BoxGeometry(...size), lambert(color), x, y, z);

/**
 * Maszyna startowa: taśma wisi na wózkach, które linki i przeciwwagi wyciągają po
 * prowadnicach. Nad każdym polem wisi osobna lampa, więc z każdego miejsca widać ją na wprost.
 */
export function createStartGate(cfg: Config) {
  const group = new THREE.Group();
  const inner = innerRadius(cfg);
  const width = cfg.track.straightWidth;
  const z0 = inner - 0.3;
  const z1 = inner + width + 0.2;
  const span = z1 - z0;
  const middle = (z0 + z1) / 2;

  const moving: { carriage: THREE.Group; weight: THREE.Mesh; wheel: THREE.Mesh; cable: THREE.Mesh }[] = [];
  for (const [z, out] of [
    [z0, -1],
    [z1, 1],
  ] as const) {
    box(group, 0x55585e, [0.7, 0.12, 0.7], X, 0.06, z);
    box(group, 0xd9dbe0, [0.16, 4.1, 0.16], X, 2.05, z);
    // prowadnice wózka od strony taśmy i obudowa przeciwwagi na zewnątrz
    for (const dx of [-0.07, 0.07]) box(group, 0x33363c, [0.03, 3.4, 0.05], X + dx, 1.75, z - out * 0.13);
    box(group, 0x2b2e34, [0.26, 0.1, 0.34], X, 3.2, z);
    const wheel = add(group, new THREE.TorusGeometry(0.13, 0.035, 8, 18), lambert(0x2b2e34), X, 4.2, z);
    wheel.rotation.y = Math.PI / 2;
    for (let k = 0; k < 3; k++) box(wheel, 0xb9bcc2, [0.24, 0.025, 0.025], 0, 0, 0).rotation.z = (k * Math.PI) / 3;

    const carriage = new THREE.Group();
    carriage.position.set(X, DOWN, z - out * 0.17);
    group.add(carriage);
    box(carriage, 0xc22f2f, [0.2, 0.42, 0.1], 0, -0.14, 0);
    for (const dy of STRANDS) box(carriage, 0x222428, [0.07, 0.05, 0.12], 0, dy, -out * 0.04);

    const weight = box(group, 0x3b3f46, [0.16, 0.4, 0.14], X, 3, z + out * 0.16);
    const cable = box(group, 0x17181b, [0.012, 1, 0.012], X, 0, z - out * 0.14);
    moving.push({ carriage, weight, wheel, cable });
  }

  // linki taśmy: gęsto podzielone, żeby mogły drgać
  const tapeMaterials = [glow(0xf4f4f4), glow(0xd62828), glow(0xf4f4f4)];
  const strands = STRANDS.map((dy, i) => {
    const geometry = new THREE.BoxGeometry(0.02, 0.035, span - 0.4, 1, 1, 48);
    const base = Float32Array.from(geometry.getAttribute('position').array);
    const mesh = add(group, geometry, tapeMaterials[i]!, X, DOWN + dy, middle);
    mesh.frustumCulled = false;
    return { mesh, base, dy };
  });

  // kratownica z lampami
  for (const y of [3.72, 3.95]) box(group, 0x8b909a, [0.07, 0.07, span], X, y, middle);
  for (let z = z0; z <= z1; z += span / 16) box(group, 0x8b909a, [0.05, 0.26, 0.05], X, 3.83, z);
  const amber = glow(0x000000);
  const green = glow(0x000000);
  const disc = new THREE.CircleGeometry(0.15, 20);
  for (let field = 0; field < FIELDS; field++) {
    const z = inner + (width / FIELDS) * (field + 0.5);
    box(group, 0x14161a, [0.18, 0.42, 0.74], X, LAMP_Y, z);
    box(group, 0x8b909a, [0.06, 0.14, 0.06], X, LAMP_Y + 0.26, z);
    for (const [material, dz] of [
      [amber, -0.18],
      [green, 0.18],
    ] as const) {
      add(group, disc, material, X - 0.095, LAMP_Y, z + dz).rotation.y = -Math.PI / 2; // twarzą do zawodników
    }
  }

  let shake = 0;

  return {
    group,
    update(state: State, dt: number) {
      const open = state.phase === 'racing' || state.phase === 'finished';
      const up = open ? state.time - state.tapeUpAt : 0;
      // szybkie szarpnięcie w górę z lekkim odbiciem na zderzaku
      const rise = open ? 1 - Math.exp(-9 * up) * (Math.cos(12 * up) + 0.75 * Math.sin(12 * up)) : 0;
      const height = DOWN + (UP - DOWN) * rise;
      for (const m of moving) {
        m.carriage.position.y = height;
        m.weight.position.y = 3 - (height - DOWN);
        m.wheel.rotation.x = (height - DOWN) / 0.13;
        m.cable.scale.y = 4.2 - height;
        m.cable.position.y = (4.2 + height) / 2;
      }
      // taśma drga po puszczeniu, a przy falstarcie po potrąceniu
      shake = state.phase === 'falseStart' ? shake + dt : 0;
      const t = state.phase === 'falseStart' ? shake : up;
      const amplitude = open || state.phase === 'falseStart' ? 0.22 * Math.exp(-3.5 * t) * Math.sin(38 * t) : 0;
      for (const { mesh, base, dy } of strands) {
        mesh.position.y = height + dy;
        const attr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < attr.count; i++) {
          const belly = Math.cos((Math.PI * base[i * 3 + 2]!) / (span - 0.4)); // 1 w środku, 0 przy wózkach
          attr.setX(i, base[i * 3]! + amplitude * belly * 0.6);
          attr.setY(i, base[i * 3 + 1]! - belly * 0.025 + amplitude * belly);
        }
        attr.needsUpdate = true;
      }

      const go = open && up < 2;
      const blink = state.phase === 'falseStart' && Math.floor(shake * 4) % 2 === 0;
      amber.color.set(state.phase === 'set' ? 0xffb000 : blink ? 0xff2010 : 0x3a2a08);
      green.color.set(go ? 0x35ff7a : blink ? 0xff2010 : 0x0c2a16);
    },
  };
}
