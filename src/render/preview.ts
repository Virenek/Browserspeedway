/** Obracany podgląd zawodnika na motocyklu (ekran Profil): te same modele i malowanie co na torze. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createBikeModel, type BikeModel } from './bikeModel';
import type { Look } from './livery';

const START_YAW = -0.6; // trzy czwarte od przodu
const SPIN = 0.35; // rad/s, dopóki gracz sam nie obróci

export function createPreview(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xd4dde8, 0x857262, 1.9));
  const sun = new THREE.DirectionalLight(0xffeace, 2.3);
  sun.position.set(2, 3, 4);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 1.2, 3.9);
  camera.lookAt(0, 0.75, 0);

  let model: BikeModel | null = null;
  let yaw = START_YAW;
  let spin = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let dragX: number | null = null;

  canvas.addEventListener('pointerdown', (e) => {
    dragX = e.clientX;
    spin = false;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragX === null) return;
    yaw += (e.clientX - dragX) * 0.01;
    dragX = e.clientX;
  });
  canvas.addEventListener('pointerup', () => (dragX = null));
  canvas.addEventListener('pointercancel', () => (dragX = null));

  /** Farby i nadruki są osobne dla każdego modelu; geometria jest wspólna z torem. */
  const release = (old: BikeModel) => {
    scene.remove(old.root);
    old.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const material of [o.material].flat() as (THREE.Material & { map?: THREE.Texture })[]) {
        material.map?.dispose();
        (material.userData.atlas as THREE.Texture | undefined)?.dispose();
        material.dispose();
      }
    });
  };

  const size = new THREE.Vector2();
  let last = performance.now();
  let frame = requestAnimationFrame(function draw(now) {
    frame = requestAnimationFrame(draw);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.getSize(size);
    if (size.x !== w || size.y !== h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    if (!model) return;
    if (spin) yaw += SPIN * dt;
    model.root.rotation.y = yaw;
    model.root.updateMatrixWorld(true);
    model.pose(0);
    renderer.render(scene, camera);
  });

  return {
    show(look: Look) {
      if (model) release(model);
      model = createBikeModel({ ...look, env });
      scene.add(model.root);
    },
    dispose() {
      cancelAnimationFrame(frame);
      if (model) release(model);
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
