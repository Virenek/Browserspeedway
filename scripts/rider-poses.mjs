// Zapisuje do scripts/rider-poses.json pozy zawodnika liczone przez grę (na prostej i w pełnym złożeniu).
// scripts/rider.py symuluje w nich ubranie. Uruchomić po zmianie pozy w src/render/rider.ts.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const root = fileURLToPath(new URL('../', import.meta.url));
// modele czytamy z dysku, a nadruki (canvas) są tu niepotrzebne
GLTFLoader.prototype.loadAsync = async function (url) {
  const file = fs.readFileSync(root + 'public/' + url.replace(/^\//, ''));
  return this.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
};
const ignore = new Proxy(() => ignore, { get: () => ignore });
globalThis.self = globalThis;
globalThis.document = { createElement: () => ({ getContext: () => ignore }) };

const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
const { createBikeModel } = await server.ssrLoadModule('/src/render/bikeModel.ts');
const { RIDERS } = await server.ssrLoadModule('/src/ui/riders.ts');
const model = createBikeModel(RIDERS[0]);
let mesh;
for (let i = 0; i < 100 && !(mesh && model.wheels.length); i++) {
  await new Promise((r) => setTimeout(r, 100));
  model.root.traverse((o) => o.isSkinnedMesh && (mesh ??= o));
}
if (!mesh || !model.wheels.length) throw new Error('modele się nie wczytały');

const poses = {};
for (const [name, turn] of [['prosto', 0], ['skret', 0.55]]) {
  model.lean.rotation.x = -turn;
  model.front.rotation.y = turn * 0.7;
  model.pose(turn);
  model.root.updateMatrixWorld(true);
  // macierze skóry: z pozy spoczynkowej do ułożonej, w układzie siatki (macierz 4×4 kolumnami)
  const bones = {};
  mesh.skeleton.bones.forEach((bone, i) => {
    const m = mesh.bindMatrixInverse.clone().multiply(bone.matrixWorld).multiply(mesh.skeleton.boneInverses[i]).multiply(mesh.bindMatrix);
    bones[bone.name] = m.elements.map((v) => +v.toFixed(6));
  });
  const down = new THREE.Vector3(0, -1, 0).applyQuaternion(mesh.getWorldQuaternion(new THREE.Quaternion()).invert());
  poses[name] = { down: down.toArray().map((v) => +v.toFixed(4)), bones };
}
fs.writeFileSync(root + 'scripts/rider-poses.json', JSON.stringify(poses) + '\n');
console.log('zapisane', Object.keys(poses.prosto.bones).length, 'kości; dół w skręcie', poses.skret.down);
await server.close();
