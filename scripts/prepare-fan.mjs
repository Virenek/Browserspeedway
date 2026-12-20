// Robi z public/models/rider.glb lekką postać dla publiczności: public/models/fan.glb.
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const root = fileURLToPath(new URL('../', import.meta.url));
const io = new NodeIO();
const doc = await io.read(root + 'public/models/rider.glb');
await MeshoptSimplifier.ready;
await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.07, error: 0.05 }));
await io.write(root + 'public/models/fan.glb', doc);
for (const p of doc.getRoot().listMeshes()[0].listPrimitives()) {
  console.log('trójkąty:', p.getIndices().getCount() / 3);
}
