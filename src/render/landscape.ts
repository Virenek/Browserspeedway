import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSky } from './light';
import { pick } from './parts';

/* Tło za stadionem: niebo, lasy na wzgórzach, drzewa i domy. Wygląd, więc może używać Math.random. */

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Kępka listków: ciemniejsze w głębi i od spodu, jasne od strony słońca. */
function leaves(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, count: number, light: number) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * radius;
    const shade = light + (-Math.sin(a) * d) / radius * 26 + (Math.random() - 0.5) * 30;
    ctx.fillStyle = `rgb(${shade * 0.8},${shade * 1.12},${shade * 0.55})`;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, 2 + Math.random() * 2.6, 1.4 + Math.random() * 1.8, a, 0, Math.PI * 2);
    ctx.fill();
  }
}

function oakTexture() {
  return paint(256, 320, (ctx) => {
    ctx.strokeStyle = '#4a3526';
    ctx.lineCap = 'round';
    const branch = (x: number, y: number, tx: number, ty: number, w: number) => {
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    };
    branch(128, 320, 128, 190, 17);
    for (const [tx, ty] of [[70, 140], [190, 135], [128, 80], [95, 170], [170, 180]]) branch(128, 215, tx!, ty!, 6);
    // korona z wielu nierównych kęp, najpierw te w głębi
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random());
      leaves(ctx, 128 + Math.cos(a) * d * 90, 130 + Math.sin(a) * d * 92, 24 + Math.random() * 16, 150, 58 + i * 1.5);
    }
  });
}

function pineTexture() {
  return paint(192, 384, (ctx) => {
    ctx.fillStyle = '#453022';
    ctx.fillRect(90, 250, 12, 134);
    // piętra gałęzi coraz węższe ku górze
    for (let tier = 0; tier < 17; tier++) {
      const y = 300 - tier * 17;
      const half = 82 - tier * 4.4;
      for (let i = 0; i < 150 - tier * 5; i++) {
        const side = Math.random() * 2 - 1;
        const x = 96 + side * half;
        const drop = Math.abs(side) * 20 + Math.random() * 12;
        const shade = 46 + tier * 1.8 + Math.random() * 30;
        ctx.strokeStyle = `rgb(${shade * 0.6},${shade * 1.05},${shade * 0.72})`;
        ctx.lineWidth = 2 + Math.random() * 2;
        ctx.beginPath();
        ctx.moveTo(x, y + drop - 8);
        ctx.lineTo(x + side * 7, y + drop + 4);
        ctx.stroke();
      }
    }
  });
}

/** Dwie skrzyżowane płaszczyzny z namalowanym drzewem; kilka trójkątów zamiast bryły. */
function card(width: number, height: number) {
  const planes = [0, Math.PI / 2].map((turn) => {
    const g = new THREE.PlaneGeometry(width, height);
    g.translate(0, height / 2, 0);
    g.rotateY(turn);
    // normalne w górę: obie strony oświetlone tak samo, bez czarnych pleców
    const normal = g.getAttribute('normal');
    for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
    return g;
  });
  return mergeGeometries(planes);
}

function trees(group: THREE.Group, count: number) {
  const material = (map: THREE.Texture) => new THREE.MeshLambertMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide });
  const kinds = [
    { mesh: new THREE.InstancedMesh(card(6.6, 8.2), material(oakTexture()), count), used: 0, tints: [0xffffff, 0xe4f0c8, 0xc8d8b8, 0xf2e8b0] },
    { mesh: new THREE.InstancedMesh(card(5, 10.5), material(pineTexture()), count), used: 0, tints: [0xffffff, 0xd8e8dc, 0xc0ccc0] },
  ];
  const at = new THREE.Matrix4();
  const color = new THREE.Color();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  // drzewa rosną kępami wokół wydłużonego stadionu
  let centre = { x: 0, z: 0 };
  for (let n = 0; n < count; n++) {
    if (n % 9 === 0) {
      const a = Math.random() * Math.PI * 2;
      const far = 1 + Math.random() * Math.random() * 1.2;
      centre = { x: Math.cos(a) * 138 * far, z: Math.sin(a) * 104 * far };
    }
    const x = centre.x + (Math.random() - 0.5) * 22;
    const z = centre.z + (Math.random() - 0.5) * 22;
    const size = 0.7 + Math.random() * 0.7;
    const kind = kinds[Math.random() < 0.55 ? 0 : 1]!;
    at.compose(new THREE.Vector3(x, -0.1, z), q.setFromAxisAngle(up, Math.random() * Math.PI), new THREE.Vector3(size, size * (0.85 + Math.random() * 0.35), size));
    kind.mesh.setMatrixAt(kind.used, at);
    kind.mesh.setColorAt(kind.used++, color.set(pick(kind.tints)));
  }
  for (const { mesh, used } of kinds) {
    mesh.count = used;
    group.add(mesh);
  }
}

/** Zalesione pasma na horyzoncie: poszarpana linia koron zamiast gładkich kopuł. */
function ridge(radius: number, height: number, colour: number) {
  const steps = 420;
  const phase = [Math.random() * 6, Math.random() * 6, Math.random() * 6];
  const pos: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const base = new THREE.Color(colour);
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const swell = 0.62 + 0.2 * Math.sin(a * 3 + phase[0]!) + 0.12 * Math.sin(a * 7 + phase[1]!) + 0.06 * Math.sin(a * 17 + phase[2]!);
    const top = height * swell + (i === steps ? 0 : Math.random() * 3.2);
    const x = Math.cos(a);
    const z = Math.sin(a);
    pos.push(x * radius, -2, z * radius, x * (radius + 14), top * 0.6, z * (radius + 14), x * (radius + 30), top, z * (radius + 30));
    for (const k of [0.72, 0.9, 1.08]) {
      const n = k * (0.9 + Math.random() * 0.2);
      colors.push(base.r * n, base.g * n, base.b * n);
    }
    if (i < steps) {
      for (const row of [0, 1]) {
        const c = i * 3 + row;
        index.push(c, c + 3, c + 1, c + 1, c + 3, c + 4);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

/** Elewacja: tynk, rzędy okien z ramami i drzwi. Jedna tekstura na wszystkie domy. */
function facadeTexture() {
  return paint(256, 128, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 128);
    for (let y = 18; y < 100; y += 42) {
      for (let x = 14; x < 240; x += 40) {
        ctx.fillStyle = '#e8e4da';
        ctx.fillRect(x - 3, y - 3, 24, 30);
        ctx.fillStyle = Math.random() < 0.2 ? '#7d8fa3' : '#33414f';
        ctx.fillRect(x, y, 18, 24);
        ctx.fillStyle = '#e8e4da';
        ctx.fillRect(x + 8, y, 2, 24);
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, 120, 256, 8);
  });
}

/** Dach dwuspadowy o podstawie w × d i wysokości h. */
function roofGeometry(w: number, h: number, d: number) {
  const shape = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

function houses(group: THREE.Group) {
  const facade = facadeTexture();
  const walls = [0xe0d8c6, 0xd2bc9c, 0xc4ccd4, 0xd8a582].map((color) => ({ material: new THREE.MeshLambertMaterial({ map: facade, color }), parts: [] as THREE.BufferGeometry[] }));
  const roofs = [0x8c3b2a, 0x5a4a45, 0x6b6f78].map((color) => ({ material: new THREE.MeshLambertMaterial({ color }), parts: [] as THREE.BufferGeometry[] }));
  const at = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + Math.random() * 0.12;
    const w = 7 + Math.random() * 8;
    const d = 6 + Math.random() * 3;
    const h = 3.2 + Math.random() * (i % 11 === 0 ? 9 : 3);
    at.compose(
      new THREE.Vector3(Math.cos(a) * (168 + Math.random() * 70), 0, Math.sin(a) * (125 + Math.random() * 60)),
      q.setFromAxisAngle(up, Math.random() * Math.PI),
      new THREE.Vector3(1, 1, 1),
    );
    const box = new THREE.BoxGeometry(w, h, d);
    box.translate(0, h / 2, 0);
    pick(walls).parts.push(box.toNonIndexed().applyMatrix4(at));
    const roof = roofGeometry(w + 0.6, 2 + Math.random(), d + 0.8);
    roof.translate(0, h, 0);
    pick(roofs).parts.push(roof.applyMatrix4(at));
    box.dispose();
  }
  for (const { material, parts } of [...walls, ...roofs]) {
    if (!parts.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.userData.ready = true;
    group.add(mesh);
    parts.forEach((p) => p.dispose());
  }
}

export function buildLandscape(treeCount: number): THREE.Group {
  const group = new THREE.Group();
  group.add(createSky());
  trees(group, treeCount);
  houses(group);
  group.add(ridge(330, 30, 0x47603f), ridge(440, 58, 0x6d8792));
  return group;
}
