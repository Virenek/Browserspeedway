import * as THREE from 'three';
import { SUN } from './light';

/*
 * Cień motocykla z zawodnikiem bez map cieni, dla niskiej jakości i telefonów. Sylwetka rzutowana
 * wzdłuż promieni słońca na tor rysuje się do małej tekstury, a ta przyciemnia nawierzchnię.
 * Tekstury toru nie trzeba przy tym próbkować drugi raz, więc kosztuje to tylko kilka czworokątów.
 */

const BIKES = 4;
const CELL = 256; // px na motocykl; komórki leżą 2 × 2
const REACH = 2.2; // m od środka komórki: tyle zajmuje motocykl razem z cieniem
const SKEW = { x: SUN.x / SUN.y, z: SUN.z / SUN.y }; // m przesunięcia cienia na metr wysokości
const MIDDLE = 0.85; // wysokość, której cień trafia w środek komórki

/** Materiały, które rzucają cień: motocykl, kask i strój; bez tablicy i styku opon. */
const CASTS = new Set(['sprzet', 'stroj']);

interface Caster {
  /** części z materiałem zwykłym i ze szkieletem osobno: jeden materiał nie zmienia wtedy programu */
  plain: THREE.Object3D[];
  skinned: THREE.Object3D[];
}

export interface ShadowSource {
  root: THREE.Object3D;
  lean: THREE.Object3D;
  /** gdzie jest zawodnik; po upadku leci osobno od motocykla */
  hips(): THREE.Vector3 | undefined;
}

export function createGroundShadows() {
  const target = new THREE.WebGLRenderTarget(CELL * 2, CELL * 2, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  target.scissorTest = true;

  const stage = () => {
    const scene = new THREE.Scene();
    scene.matrixWorldAutoUpdate = false; // części mają już policzone położenie w prawdziwej scenie
    scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, depthTest: false, depthWrite: false, fog: false });
    return scene;
  };
  const plain = stage();
  const skinned = stage();
  const camera = new THREE.Camera();
  camera.matrixWorldAutoUpdate = false;

  const corners = new THREE.BufferAttribute(new Float32Array(BIKES * 4 * 3), 3);
  corners.setUsage(THREE.DynamicDrawUsage);
  const uv = new Float32Array(BIKES * 4 * 2);
  const index: number[] = [];
  for (let i = 0; i < BIKES; i++) {
    for (let k = 0; k < 4; k++) uv.set([((i % 2) + (k % 2)) / 2, ((i >> 1) + (k >> 1)) / 2], (i * 4 + k) * 2);
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', corners);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { map: { value: target.texture } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vFar;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vFar = clamp(-mv.z / 420.0, 0.0, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec2 vUv;
        varying float vFar;
        void main() {
          float light = 0.0;
          for (int i = 0; i < 4; i++) {
            float a = float(i) * 1.5708 + 0.6;
            light += texture2D(map, vUv + vec2(cos(a), sin(a)) * ${(1.1 / (CELL * 2)).toFixed(5)}).r;
          }
          // w cieniu zostaje samo światło nieba, dlatego jest chłodniejszy
          gl_FragColor = vec4(mix(vec3(0.56, 0.61, 0.68), vec3(1.0), max(light * 0.25, vFar)), 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      // wynik = cień · tor
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -1; // jak koleiny: na torze, ale pod pyłem

  const casters = new WeakMap<THREE.Object3D, Caster>();
  const collect = (lean: THREE.Object3D) => {
    const found: Caster = { plain: [], skinned: [] };
    lean.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !CASTS.has((o.material as THREE.Material).name)) return;
      (o instanceof THREE.SkinnedMesh ? found.skinned : found.plain).push(o);
    });
    return found;
  };

  const centres = Array.from({ length: BIKES }, () => ({ x: 0, z: 0, half: 0 }));
  const white = new THREE.Color(0xffffff);
  const clear = new THREE.Color();
  /** czyj cień jest w komórce; póki nie ma tam całego modelu, rysuje się ją poza kolejnością */
  const owners: (THREE.Object3D | undefined)[] = [];
  let turn = 0;

  function render(renderer: THREE.WebGLRenderer, i: number, model: ShadowSource) {
    let caster = casters.get(model.lean);
    // modele doczytują się w tle; dopóki czegoś brakuje, zbieramy części od nowa
    if (!caster?.plain.length || !caster.skinned.length) casters.set(model.lean, (caster = collect(model.lean)));
    const { x, z, half } = centres[i]!;
    // rzut wzdłuż słońca na y = 0; wysokość idzie w głębię tylko po to, żeby zmieścić się w bryle widzenia
    camera.projectionMatrix.set(
      1 / half, -SKEW.x / half, 0, -x / half,
      0, SKEW.z / half, -1 / half, z / half,
      0, 0.1, 0, -0.5,
      0, 0, 0, 1,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    target.viewport.set((i % 2) * CELL, (i >> 1) * CELL, CELL, CELL);
    target.scissor.copy(target.viewport);
    model.root.updateMatrixWorld();
    renderer.setRenderTarget(target);
    renderer.clear();
    for (const [scene, parts] of [[plain, caster.plain], [skinned, caster.skinned]] as const) {
      if (!parts.length) continue;
      scene.children = parts;
      renderer.render(scene, camera);
    }
    owners[i] = caster.plain.length && caster.skinned.length ? model.lean : undefined;
  }

  return {
    mesh,
    /** `watched`: motocykle, za którymi jedzie kamera; ich cień odświeża się najczęściej, reszta na zmianę. */
    update(renderer: THREE.WebGLRenderer, models: ShadowSource[], watched: number[]) {
      const count = Math.min(models.length, BIKES);
      if (!count) return;
      for (let i = 0; i < count; i++) {
        const model = models[i]!;
        const at = model.root.position;
        const rider = model.hips() ?? at;
        // po upadku zawodnik leży obok motocykla: komórka obejmuje oboje
        const apart = Math.max(0, Math.hypot(rider.x - at.x, rider.z - at.z) - 0.8);
        const mix = apart > 0 ? 0.5 : 0;
        const c = centres[i]!;
        c.x = at.x + (rider.x - at.x) * mix - SKEW.x * MIDDLE;
        c.z = at.z + (rider.z - at.z) * mix - SKEW.z * MIDDLE;
        c.half = Math.min(7, REACH + apart * 0.6);
        for (let k = 0; k < 4; k++) corners.setXYZ(i * 4 + k, c.x + (k % 2 ? 1 : -1) * c.half, 0.012, c.z - (k >> 1 ? 1 : -1) * c.half);
      }
      corners.needsUpdate = true;
      geometry.setDrawRange(0, count * 6);

      const alpha = renderer.getClearAlpha();
      const auto = renderer.autoClear;
      renderer.getClearColor(clear);
      renderer.setClearColor(white, 1);
      renderer.autoClear = false;
      turn++;
      const others = models.map((_, i) => i).filter((i) => i < count && !watched.includes(i));
      const row = turn % 2 || !others.length ? watched : others;
      const next = row[(turn >> 1) % row.length];
      for (let i = 0; i < count; i++) if (i === next || owners[i] !== models[i]!.lean) render(renderer, i, models[i]!);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clear, alpha);
      renderer.autoClear = auto;
    },
  };
}
