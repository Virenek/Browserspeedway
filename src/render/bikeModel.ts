import * as THREE from 'three';

export interface BikeModel {
  root: THREE.Group; // pozycja i kierunek
  lean: THREE.Group; // pochylenie
  front: THREE.Group; // kierownica z przednim kołem
}

const mat = (color: number) => new THREE.MeshLambertMaterial({ color });

/** Motocykl i zawodnik z prymitywów; oś +x to przód. */
export function createBikeModel(helmetColor: number): BikeModel {
  const root = new THREE.Group();
  const lean = new THREE.Group();
  const front = new THREE.Group();
  root.add(lean);

  const dark = mat(0x151515);
  const wheel = (r: number) => new THREE.Mesh(new THREE.TorusGeometry(r, 0.07, 8, 24), dark);
  const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z = 0, tilt = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.rotation.z = tilt;
    lean.add(mesh);
    return mesh;
  };

  const rear = wheel(0.32);
  rear.position.set(-0.65, 0.39, 0);
  lean.add(rear);
  front.position.set(0.55, 0.45, 0);
  const frontWheel = wheel(0.38);
  frontWheel.position.x = 0.15;
  const bars = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.8), mat(0xcccccc));
  bars.position.set(-0.08, 0.6, 0);
  const fork = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 0.14), mat(0xcccccc));
  fork.position.set(0.03, 0.3, 0);
  fork.rotation.z = 0.4;
  front.add(frontWheel, bars, fork);
  lean.add(front);

  box(mat(0x666a70), 0.55, 0.32, 0.24, -0.05, 0.42); // silnik
  box(mat(helmetColor), 0.75, 0.2, 0.26, -0.1, 0.72); // rama i siodło
  const suit = mat(0x22252c);
  box(suit, 0.34, 0.6, 0.38, -0.12, 1.14, 0, -0.6); // tułów
  box(mat(helmetColor), 0.3, 0.3, 0.4, -0.08, 1.18, 0, -0.6); // plastron
  box(suit, 0.5, 0.14, 0.14, -0.15, 0.82, 0.22);
  box(suit, 0.5, 0.14, 0.14, -0.15, 0.82, -0.22);
  box(suit, 0.55, 0.1, 0.1, 0.28, 1.17, 0.26, -0.2);
  box(suit, 0.55, 0.1, 0.1, 0.28, 1.17, -0.26, -0.2);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), mat(helmetColor));
  helmet.position.set(0.2, 1.52, 0);
  lean.add(helmet);

  box(mat(helmetColor), 0.5, 0.06, 0.22, -0.75, 0.8, 0, 0.25); // błotnik
  box(mat(0xf2f2f2), 0.3, 0.26, 0.02, -0.45, 0.72, 0.15); // tablice z boku
  box(mat(0xf2f2f2), 0.3, 0.26, 0.02, -0.45, 0.72, -0.15);
  box(mat(0xaaaaaa), 0.85, 0.07, 0.07, -0.45, 0.36, 0.18, 0.08); // wydech
  box(dark, 0.14, 0.1, 0.34, 0.24, 1.53); // gogle

  // prosty cień, żeby motocykl stał na torze
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(1.15, 0.45, 1);
  shadow.position.y = 0.012;
  root.add(shadow);

  return { root, lean, front };
}
