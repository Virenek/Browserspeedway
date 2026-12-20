// Przerabia postać z paczki Universal Base Characters (assets-src) na public/models/rider.glb:
// zostawia samo ciało, wyszczupla je i pogrubia buty.
// Paczka: https://quaternius.com/packs/universalbasecharacters.html (CC0), wersja Standard.
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup } from '@gltf-transform/functions';
const root = fileURLToPath(new URL('../', import.meta.url));
const io = new NodeIO();
const dir = root + 'assets-src/Universal Base Characters[Standard]/Base Characters/Godot - UE/';
const json = JSON.parse(fs.readFileSync(dir + 'Superhero_Male_FullBody.gltf'));
// paczka odwołuje się do brakującej tekstury; i tak nie bierzemy żadnych
delete json.images; delete json.textures; delete json.samplers;
for (const m of json.materials) { for (const k of Object.keys(m)) if (k !== 'name') delete m[k]; }
const doc = await io.readJSON({ json, resources: { [json.buffers[0].uri]: new Uint8Array(fs.readFileSync(dir + json.buffers[0].uri)) } });
// sylwetka z paczki to kulturysta: każdy wierzchołek przysuwamy do osi kości, które go ruszają
const skin = doc.getRoot().listSkins()[0], ibm = skin.getInverseBindMatrices(), joints = skin.listJoints();
const bind = joints.map((j, i) => { const m = ibm.getElement(i, []); return [0,1,2].map(r => -(m[r*4]*m[12] + m[r*4+1]*m[13] + m[r*4+2]*m[14])); });
const at = name => { if (joints.findIndex(j => j.getName() === name) < 0) throw new Error('brak kości ' + name); return bind[joints.findIndex(j => j.getName() === name)]; };
const NARROW = { pelvis: ['spine_01', .9], spine_01: ['spine_02', .8], spine_02: ['spine_03', .8], spine_03: ['neck_01', .8], neck_01: ['Head', .82] };
for (const s of ['l', 'r']) Object.assign(NARROW, { ['clavicle_'+s]: ['upperarm_'+s, .8], ['upperarm_'+s]: ['lowerarm_'+s, .7], ['lowerarm_'+s]: ['hand_'+s, .78], ['thigh_'+s]: ['calf_'+s, .8], ['calf_'+s]: ['foot_'+s, .86], ['foot_'+s]: ['ball_'+s, 1.28], ['ball_'+s]: ['ball_leaf_'+s, 1.35] });
function slim(pos, nrm, p) {
  const J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0');
  for (let v = 0; v < pos.length / 3; v++) {
    const j = J.getElement(v, []), w = W.getElement(v, []), at3 = [pos[v*3], pos[v*3+1], pos[v*3+2]], out = [0,0,0];
    for (let k = 0; k < 4; k++) {
      const rule = NARROW[joints[j[k]].getName()];
      let q = at3;
      if (rule) { const a = bind[j[k]], d = at(rule[0]).map((x,i) => x-a[i]), t = at3.reduce((s,x,i) => s+(x-a[i])*d[i], 0) / d.reduce((s,x) => s+x*x, 0);
        q = at3.map((x,i) => { const foot = a[i] + d[i]*t; return foot + (x-foot)*rule[1]; }); }
      for (let i = 0; i < 3; i++) out[i] += w[k]*q[i];
    }
    const sum = w[0]+w[1]+w[2]+w[3];
    for (let i = 0; i < 3; i++) pos[v*3+i] = out[i]/sum + nrm[v*3+i]*0.006;
  }
}
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  if (node.getName() !== 'SuperHero_Male') { node.dispose(); continue; }
  for (const p of mesh.listPrimitives()) {
    p.setMaterial(null);
    for (const s of p.listSemantics()) if (!['POSITION','NORMAL','JOINTS_0','WEIGHTS_0'].includes(s)) p.setAttribute(s, null);
    // kewlar z ochraniaczami jest grubszy niż gołe ciało
    const pos = p.getAttribute('POSITION').getArray().slice(), nrm = p.getAttribute('NORMAL').getArray();
    slim(pos, nrm, p);
    p.getAttribute('POSITION').setArray(pos);
  }
}
for (const t of doc.getRoot().listTextures()) t.dispose();
for (const m of doc.getRoot().listMaterials()) m.dispose();
await doc.transform(prune({ keepLeaves: true }), dedup());
await io.write(root + 'public/models/rider.glb', doc);
