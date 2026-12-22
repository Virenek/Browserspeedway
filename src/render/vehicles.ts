import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { weathered } from './textures';

/*
 * Pojazdy na murawie: ciągnik z włóką do równania toru i karetka.
 * Przód to +x, koła stoją na y = 0.
 */

type Vec = [number, number, number];

/** Zbiera części według materiału i skleja je, żeby pojazd to było kilka wywołań rysowania. */
function assembly() {
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (material: THREE.Material, geometry: THREE.BufferGeometry, at: Vec = [0, 0, 0], turn: Vec = [0, 0, 0]) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(1, 1, 1)));
    parts.set(material, [...(parts.get(material) ?? []), g]);
    geometry.dispose();
  };
  return {
    add,
    box: (material: THREE.Material, size: Vec, at: Vec, turn?: Vec) => add(material, new THREE.BoxGeometry(...size), at, turn),
    /** walec; `axis` to kierunek osi */
    rod: (material: THREE.Material, radius: number, length: number, at: Vec, axis: 'x' | 'y' | 'z' = 'y', sides = 12) =>
      add(material, new THREE.CylinderGeometry(radius, radius, length, sides), at, axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]),
    /** bryła z profilu bocznego (x, y) o szerokości `width`, z zaokrąglonymi krawędziami */
    profile(material: THREE.Material, points: [number, number][], width: number, bevel = 0.06) {
      const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 2 });
      add(material, g, [0, 0, -width / 2 + bevel]);
    },
    build() {
      const group = new THREE.Group();
      for (const [material, list] of parts) {
        const merged = mergeGeometries(list);
        list.forEach((g) => g.dispose());
        const mesh = new THREE.Mesh(merged, material);
        mesh.userData.ready = true; // już sklejone: bake() ma go nie ruszać
        group.add(mesh);
      }
      return group;
    },
  };
}

const paint = (color: number, shininess = 45) => weathered(new THREE.MeshPhongMaterial({ color, specular: 0x555555, shininess }));
const rubber = () => weathered(new THREE.MeshLambertMaterial({ color: 0x1b1b1d }));
const glass = () => new THREE.MeshPhongMaterial({ color: 0x26384a, specular: 0xbfd4ee, shininess: 140 });

/** Koło: opona z zaokrąglonymi barkami, felga i piasta; `lugs` to jodełka traktorowego bieżnika. */
function wheel(a: ReturnType<typeof assembly>, tyre: THREE.Material, rim: THREE.Material, dark: THREE.Material, at: Vec, radius: number, width: number, lugs = 0) {
  const [x, y, z] = at;
  const out = Math.sign(z) || 1;
  const inner = radius * 0.62;
  const half = width / 2;
  const section = [
    [inner, -half], [radius * 0.93, -half], [radius, -half * 0.62], [radius, half * 0.62], [radius * 0.93, half], [inner, half],
  ].map(([r, h]) => new THREE.Vector2(r!, h!));
  a.add(tyre, new THREE.LatheGeometry(section, 28), at, [Math.PI / 2, 0, 0]);
  a.rod(rim, inner * 1.02, width * 0.55, at, 'z', 24);
  a.add(rim, new THREE.TorusGeometry(inner * 0.9, radius * 0.045, 8, 24), [x, y, z + out * half * 0.62]);
  a.rod(dark, inner * 0.42, width * 0.66, at, 'z', 16);
  a.rod(rim, inner * 0.2, width * 0.8, at, 'z', 10);
  for (let i = 0; i < 6; i++) {
    const t = (i / 6) * Math.PI * 2;
    a.rod(dark, radius * 0.028, width * 0.7, [x + Math.cos(t) * inner * 0.3, y + Math.sin(t) * inner * 0.3, z], 'z', 6);
  }
  for (let i = 0; i < lugs; i++) {
    const t = (i / lugs) * Math.PI * 2;
    for (const side of [-1, 1]) {
      const bar = new THREE.BoxGeometry(radius * 0.09, width * 0.54, radius * 0.11);
      bar.rotateZ(side * 0.5);
      bar.rotateX(Math.PI / 2);
      // promień na zewnątrz to lokalne +x po obrocie wokół osi koła
      bar.rotateY(0);
      const m = new THREE.Matrix4().makeRotationZ(t + side * 0.09);
      bar.translate(radius * 0.995, 0, side * width * 0.24);
      bar.applyMatrix4(m);
      a.add(tyre, bar, at);
    }
  }
}

export function createTractor() {
  const a = assembly();
  const body = paint(0xc02a22);
  const dark = paint(0x24262a, 20);
  const steel = paint(0x8d9298, 70);
  const rim = paint(0xe6e2d6);
  const tyre = rubber();
  const window = glass();
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff4c8 });
  const amber = new THREE.MeshPhongMaterial({ color: 0xff9a14, emissive: 0x3a1c00 });

  // rama, silnik i maska opadająca ku przodowi
  a.box(dark, [2.7, 0.3, 0.55], [0.25, 0.72, 0]);
  a.box(dark, [0.95, 0.42, 0.5], [0.85, 0.95, 0]);
  a.profile(body, [[0.35, 1.1], [2.0, 1.1], [2.04, 1.55], [1.85, 1.68], [0.35, 1.8]], 0.78, 0.09);
  a.box(dark, [0.06, 0.42, 0.62], [2.05, 1.32, 0]);
  for (let i = 0; i < 6; i++) a.box(steel, [0.03, 0.022, 0.56], [2.09, 1.16 + i * 0.065, 0]);
  for (const z of [-0.24, 0.24]) a.rod(lamp, 0.075, 0.05, [2.07, 1.6, z], 'x');
  a.box(dark, [0.28, 0.32, 0.75], [2.12, 0.72, 0]); // obciążniki
  a.rod(dark, 0.07, 1.25, [0.75, 2.3, 0.3]); // komin
  a.rod(steel, 0.09, 0.45, [0.75, 2.05, 0.3]);

  // kabina: słupki, szyby, dach z kogutem
  const floor = 1.2;
  a.box(dark, [1.35, 0.12, 1.3], [-0.38, floor, 0]);
  a.box(body, [0.1, 0.55, 1.2], [0.28, floor + 0.3, 0]);
  a.box(body, [1.2, 0.4, 0.08], [-0.4, floor + 0.24, 0.6]);
  a.box(body, [1.2, 0.4, 0.08], [-0.4, floor + 0.24, -0.6]);
  for (const x of [-1.0, 0.27]) {
    for (const z of [-0.61, 0.61]) a.box(dark, [0.08, 1.35, 0.08], [x, floor + 0.72, z]);
  }
  for (const z of [-0.62, 0.62]) {
    a.box(window, [1.2, 0.82, 0.02], [-0.37, floor + 0.88, z]);
    a.box(dark, [0.05, 0.84, 0.035], [-0.3, floor + 0.88, z]);
  }
  a.box(window, [0.02, 0.8, 1.14], [0.28, floor + 0.95, 0]);
  a.box(window, [0.02, 0.8, 1.14], [-1.01, floor + 0.9, 0]);
  a.profile(body, [[-1.12, floor + 1.38], [0.48, floor + 1.38], [0.38, floor + 1.56], [-1.05, floor + 1.56]], 1.36, 0.07);
  a.rod(amber, 0.08, 0.14, [-0.6, floor + 1.65, 0.3]);
  for (const z of [-0.45, 0.45]) a.box(lamp, [0.04, 0.09, 0.16], [0.46, floor + 1.45, z]);
  a.box(dark, [0.42, 0.12, 0.45], [-0.62, floor + 0.34, 0]); // siedzenie
  a.box(dark, [0.1, 0.5, 0.45], [-0.84, floor + 0.62, 0]);
  a.add(dark, new THREE.TorusGeometry(0.17, 0.025, 8, 20), [0.02, floor + 0.62, 0], [0, Math.PI / 2, -0.5]);
  for (const z of [-0.8, 0.8]) {
    a.rod(dark, 0.012, 0.3, [0.3, floor + 0.95, z * 0.95], 'z', 6);
    a.box(dark, [0.06, 0.26, 0.16], [0.3, floor + 0.98, z * 1.14]);
  }

  // koła i błotniki
  for (const z of [-0.82, 0.82]) {
    wheel(a, tyre, rim, dark, [-0.75, 0.82, z], 0.82, 0.46, 18);
    wheel(a, tyre, rim, dark, [1.5, 0.47, z * 0.92], 0.47, 0.28, 12);
    a.add(body, new THREE.CylinderGeometry(0.94, 0.94, 0.5, 20, 1, true, Math.PI * 0.55, Math.PI * 0.9), [-0.75, 0.82, z], [Math.PI / 2, 0, 0]);
    a.box(lamp, [0.04, 0.08, 0.1], [-1.62, 1.35, z]);
  }
  a.rod(dark, 0.07, 1.6, [1.5, 0.47, 0], 'z');

  // zaczep i włóka: dwie belki z zębami i ciągnięta mata
  for (const z of [-0.45, 0.45]) {
    a.box(dark, [1.0, 0.07, 0.07], [-1.75, 0.55, z * 0.7], [0, 0, 0.3]);
    a.box(dark, [0.07, 0.07, 1.3], [-2.55, 0.32, z]);
  }
  for (const x of [-2.25, -2.75]) a.box(body, [0.14, 0.12, 2.9], [x, 0.3, 0]);
  for (const z of [-1.4, -0.7, 0, 0.7, 1.4]) a.box(body, [0.62, 0.08, 0.1], [-2.5, 0.34, z]);
  for (let k = -9; k <= 9; k++) {
    for (const [x, shift] of [[-2.25, 0], [-2.75, 0.075]] as const) a.box(steel, [0.035, 0.26, 0.035], [x, 0.13, k * 0.15 + shift], [0, 0, -0.25]);
  }
  a.box(tyre, [0.75, 0.025, 2.95], [-3.3, 0.03, 0]);
  for (const z of [-1.3, 1.3]) a.rod(dark, 0.012, 0.5, [-2.95, 0.18, z], 'x', 6);

  const group = a.build();
  group.name = 'traktor';
  return group;
}

/** Bok karetki: żółto-czerwone pasy, zielony krzyż i napis; szyby są osobnymi bryłami. */
function liveryTexture(mirrored: boolean) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 16; i++) {
    for (const row of [0, 1]) {
      ctx.fillStyle = (i + row) % 2 ? '#d5221d' : '#e8e21a';
      ctx.fillRect(i * 64, 130 + row * 36, 64, 36);
    }
  }
  ctx.fillStyle = '#c4161c';
  ctx.font = '900 62px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AMBULANS', 512, 82);
  ctx.fillStyle = '#12804a';
  for (const x of [mirrored ? 850 : 174]) {
    ctx.fillRect(x - 14, 40, 28, 84);
    ctx.fillRect(x - 42, 68, 84, 28);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createAmbulance() {
  const a = assembly();
  const white = paint(0xf2f3f1, 80);
  const dark = paint(0x2a2d31, 20);
  const steel = paint(0xb8bcc2, 90);
  const red = paint(0xc4161c);
  const tyre = rubber();
  const window = glass();
  const headlight = new THREE.MeshBasicMaterial({ color: 0xf4f8ff });
  const tail = new THREE.MeshBasicMaterial({ color: 0xc81010 });

  // kabina z pochyłą szybą i wysoka zabudowa medyczna
  a.profile(white, [[0.9, 0.55], [2.95, 0.55], [3.02, 1.2], [2.55, 1.42], [1.95, 2.28], [0.9, 2.36]], 2.05, 0.14);
  a.profile(white, [[-2.55, 0.55], [1.0, 0.55], [1.0, 2.75], [0.75, 2.88], [-2.45, 2.88], [-2.55, 2.75]], 2.16, 0.1);
  // szyba czołowa leży na skosie, boczne w drzwiach kabiny
  a.box(window, [0.03, 0.9, 1.82], [2.27, 1.87, 0], [0, 0, 0.62]);
  for (const z of [-1.035, 1.035]) {
    a.profile(window, [[1.12, 1.45], [2.34, 1.45], [1.87, 2.13], [1.12, 2.17]].map(([x, y]) => [x!, y!] as [number, number]), 0.001, 0);
    a.box(dark, [0.025, 1.45, 0.012], [1.05, 1.35, z]);
    a.box(dark, [0.22, 0.04, 0.03], [1.3, 1.3, z * 1.01]);
    a.rod(dark, 0.015, 0.22, [2.4, 1.52, z * 1.1], 'z', 6);
    a.box(dark, [0.09, 0.32, 0.18], [2.42, 1.62, z * 1.22]);
  }
  a.box(window, [1.1, 0.55, 0.03], [-1.0, 2.25, 1.085]);
  // zderzaki, atrapa i światła
  a.box(dark, [0.24, 0.32, 2.1], [3.0, 0.66, 0]);
  a.box(dark, [0.2, 0.28, 2.12], [-2.62, 0.66, 0]);
  a.box(dark, [0.05, 0.28, 1.1], [3.03, 0.98, 0]);
  for (let i = 0; i < 4; i++) a.box(steel, [0.02, 0.025, 1.0], [3.065, 0.88 + i * 0.066, 0]);
  for (const z of [-0.77, 0.77]) {
    a.box(headlight, [0.05, 0.16, 0.34], [3.0, 1.04, z]);
    a.box(tail, [0.04, 0.42, 0.16], [-2.66, 1.3, z * 1.25]);
    a.box(dark, [0.025, 1.6, 0.03], [-2.66, 1.7, z * 0.02]);
  }
  a.box(window, [0.03, 0.5, 0.62], [-2.66, 2.2, -0.38]);
  a.box(window, [0.03, 0.5, 0.62], [-2.66, 2.2, 0.38]);
  for (let i = 0; i < 6; i++) a.box(i % 2 ? red : white, [0.03, 0.26, 0.34], [-2.665, 0.98, -0.85 + i * 0.34]);
  // podwozie, nadkola, koła
  a.box(dark, [4.9, 0.3, 1.7], [0.2, 0.5, 0]);
  for (const x of [-1.75, 2.05]) {
    for (const z of [-0.98, 0.98]) {
      a.add(dark, new THREE.TorusGeometry(0.47, 0.07, 6, 16, Math.PI), [x, 0.42, z * 1.08]);
      wheel(a, tyre, steel, dark, [x, 0.42, z], 0.42, 0.28);
    }
  }
  // podstawa belki na dachu
  a.box(dark, [0.45, 0.09, 1.7], [0.55, 2.93, 0]);

  const group = a.build();
  group.name = 'karetka';
  for (const side of [1, -1]) {
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(3.44, 1.72),
      new THREE.MeshPhongMaterial({ map: liveryTexture(side < 0), transparent: true, specular: 0x333333, shininess: 60 }),
    );
    decal.position.set(-0.77, 1.5, side * 1.085);
    if (side < 0) decal.rotation.y = Math.PI;
    group.add(decal);
  }
  const beacons = [-0.55, 0.55].map((z) => {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.56), new THREE.MeshLambertMaterial({ color: 0x1d3f8f }));
    light.position.set(0.55, 3.05, z);
    group.add(light);
    return light;
  });
  return { group, beacons };
}
