/** Obracany podgląd zawodnika na motocyklu (ekran Profil): te same modele i malowanie co na torze. */
import * as THREE from 'three';
import { createBikeModel, type BikeModel } from './bikeModel';
import { createSurroundings } from './light';
import type { Look } from './livery';

const START_YAW = -0.6; // trzy czwarte od przodu
const FOV = 30; // ° w pionie
const SPIN = 0.35; // rad/s, dopóki gracz sam nie obróci

export function createPreview(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  const env = createSurroundings(renderer);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xd4dde8, 0x857262, 1.9));
  const sun = new THREE.DirectionalLight(0xffeace, 2.3);
  sun.position.set(2, 3, 4);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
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
      if (o.geometry.userData.own) o.geometry.dispose();
      if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
      for (const material of [o.material].flat() as THREE.Material[]) {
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
      // w wąskim okienku szerszy kąt, żeby motocykl z boku mieścił się od deflektora po przednie koło
      const { degToRad, radToDeg } = THREE.MathUtils;
      camera.fov = 2 * radToDeg(Math.atan(Math.tan(degToRad(FOV / 2)) * Math.max(1, 1.2 / camera.aspect)));
      camera.updateProjectionMatrix();
    }
    if (!model) return;
    if (spin) yaw += SPIN * dt;
    model.root.rotation.y = yaw;
    model.root.updateMatrixWorld(true);
    model.pose();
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
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
