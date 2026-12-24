// @ts-expect-error: projekt nie ma typów Node, a test czyta plik modelu z dysku
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PIECES } from '../src/render/suit';

/** Strój buduje scripts/rider.py, a gra maluje go po nazwach części i układa kształtami z symulacji. */
interface Gltf {
  meshes: { primitives: { material: number; targets?: unknown[] }[]; extras?: { targetNames?: string[] } }[];
  materials: { name: string }[];
}
const file = readFileSync('public/models/kit.glb');
const gltf = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as Gltf;
const suit = gltf.meshes.find((m) => m.extras?.targetNames)!;

it('strój składa się z części, które gra umie pomalować', () => {
  const names = suit.primitives.map((p) => gltf.materials[p.material]!.name);
  expect(names.sort()).toEqual([...PIECES].sort());
});

it('każda część ma oba kształty tkaniny: na wprost i w łuku', () => {
  expect(suit.extras!.targetNames).toEqual(['prosto', 'skret']);
  for (const p of suit.primitives) expect(p.targets).toHaveLength(2);
});
