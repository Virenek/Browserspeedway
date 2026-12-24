// @ts-expect-error: projekt nie ma typów Node, a test czyta plik modelu z dysku
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { liveryUv, PAINTED, type Painted } from '../src/render/livery';

/** Model buduje scripts/bike.py, a kolory i malowanie nakłada gra po nazwach części i materiałów. */
interface Gltf {
  nodes: { name: string; mesh?: number; translation?: number[]; children?: number[] }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  materials: { name: string }[];
  accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}
const file = readFileSync('public/models/bike.glb');
const jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.toString('utf8', 20, 20 + jsonLength)) as Gltf;
const bin = 20 + jsonLength + 8;

function* points(accessor: number) {
  const a = gltf.accessors[accessor]!;
  const view = gltf.bufferViews[a.bufferView]!;
  for (let i = 0; i < a.count; i++) {
    const at = bin + (view.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * (view.byteStride ?? 12);
    yield [file.readFloatLE(at), file.readFloatLE(at + 4), file.readFloatLE(at + 8)] as const;
  }
}
/** indeksy trójkątów: 16- albo 32-bitowe */
const indices = (accessor: number) => {
  const a = gltf.accessors[accessor]!;
  const from = bin + (gltf.bufferViews[a.bufferView]!.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return Array.from({ length: a.count }, (_, i): number => (a.componentType === 5125 ? file.readUInt32LE(from + i * 4) : file.readUInt16LE(from + i * 2)));
};
const painted = ({ mesh, translation = [0, 0, 0], name }: Gltf['nodes'][number]) =>
  gltf.meshes[mesh!]!.primitives
    .map((p) => ({ part: gltf.materials[p.material]!.name, at: p.attributes.POSITION!, faces: p.indices, shift: name.endsWith('Wheel') ? [0, 0, 0] : translation }))
    .filter(({ part }) => PAINTED.has(part));

it('model ma wszystkie części i cieniowanie zakamarków', () => {
  expect(gltf.nodes.map((n) => n.name).sort()).toEqual(['body', 'front', 'frontWheel', 'rearWheel']);
  for (const p of gltf.meshes.flatMap((m) => m.primitives)) expect(p.attributes).toHaveProperty('COLOR_0');
});

it('każda malowana część mieści się w swoim miejscu na teksturze', () => {
  const found = gltf.nodes.flatMap(painted);
  expect(new Set(found.map((f) => f.part))).toEqual(PAINTED);
  for (const { part, at, shift } of found) {
    for (const [x, y, z] of points(at)) {
      const [u, v] = liveryUv(part as Painted, x + shift[0]!, y + shift[1]!, z + shift[2]!);
      // brzeg tekstury znaczyłby, że punkt wypadł poza nią i ma rozmazany kolor
      expect(u > 0 && u < 1 && v > 0 && v < 1, `${part} (${x}, ${y}, ${z}) → ${u}, ${v}`).toBe(true);
    }
  }
});

it('żaden trójkąt osłon nie łączy prawego boku z lewym, bo rozmazałby malowanie', () => {
  for (const { at, faces } of gltf.nodes.flatMap(painted).filter((p) => p.part === 'tank')) {
    const z = [...points(at)].map((p) => p[2]);
    const order = indices(faces);
    for (let i = 0; i < order.length; i += 3) {
      const [low, , high] = order.slice(i, i + 3).map((k) => z[k]!).sort((a, b) => a - b) as [number, number, number];
      expect(low >= 0 || high < 0 || high - low < 0.002, `${low} … ${high}`).toBe(true);
    }
  }
});
