import * as THREE from 'three';

const R = 0.148;

/** Kask pełny ze szczęką i goglami; +x przód, środek w środku głowy. */
export function createHelmet(color: THREE.Color): THREE.Group {
  const helmet = new THREE.Group();
  const paint = new THREE.MeshPhongMaterial({ color, shininess: 60, specular: 0x555555, side: THREE.DoubleSide });
  const black = new THREE.MeshLambertMaterial({ color: 0x0e0e10, side: THREE.DoubleSide });
  const lens = new THREE.MeshPhongMaterial({ color: 0x1a2b3c, shininess: 160, specular: 0xaaccff });
  const light = color.r * 0.3 + color.g * 0.6 + color.b * 0.1 > 0.4;

  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    helmet.add(mesh);
    return mesh;
  };

  // wspólny kształt skorupy i gogli: szczęka wysunięta do przodu, płaski dół
  const shape = (g: THREE.BufferGeometry) => {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i) * 1.08;
      let y = Math.max(p.getY(i), -0.115);
      const jaw = THREE.MathUtils.clamp(-y / 0.09, 0, 1) * Math.max(0, x / R);
      x *= 1 + 0.5 * jaw;
      y *= 1 + 0.16 * jaw;
      p.setXYZ(i, x, y, p.getZ(i) * 0.95);
    }
    g.computeVertexNormals();
    return g;
  };
  add(shape(new THREE.SphereGeometry(R, 32, 24)), paint);

  // wycinek sfery wokół przodu (+x to phi = π), układany na skorupie
  const patch = (radius: number, half: number, from: number, to: number) =>
    shape(new THREE.SphereGeometry(radius, 48, 12, Math.PI - half, half * 2, from, to - from));
  add(patch(R + 0.003, Math.PI, 1.44, 1.62), black); // pasek gogli dookoła
  add(patch(R + 0.007, 1.12, 1.24, 1.84), black); // ramka
  add(patch(R + 0.011, 0.96, 1.31, 1.76), lens);

  // pasek przez środek czaszki i wlot powietrza na szczęce
  const stripe = new THREE.TorusGeometry(R + 0.001, 0.012, 6, 32, 2.1);
  stripe.rotateZ(0.75);
  add(stripe, light ? black : new THREE.MeshLambertMaterial({ color: 0xf2f2f2 })).scale.set(1.08, 1, 0.5);
  add(new THREE.BoxGeometry(0.02, 0.028, 0.085), black, 0.174, -0.086);

  // proporcje ze zdjęć: ok. 25 cm szerokości i 31 cm długości, czyli połowa szerokości barków
  helmet.scale.set(0.84, 0.93, 0.87);
  return helmet;
}
