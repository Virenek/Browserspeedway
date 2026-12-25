import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius } from '../sim/track';
import { lookAlongSun, SHADOW_OF, silhouettes } from './sunProjection';

/*
 * Nieruchomy cień wysokich rzeczy: dachu, trybun i masztów. Mapa cieni z light.ts obejmuje tylko 40 m wokół
 * zawodnika i ucina to, co wisi wysoko, więc cień dachu urywał się i wędrował za motocyklem. Tutaj cały
 * stadion rzutuje się raz, wzdłuż promieni słońca, na płaski obrazek toru, a materiały tylko z niego czytają.
 */

const TALL = 3; // m: niższe rzeczy (banda, tablice, ludzie) mają dokładniejszy cień z mapy cieni
const MARGIN = 14; // m za bandą
/** tyle słońca dochodzi w cień: jasny dach je przepuszcza, a trybuny odbijają */
const GLOW = 0.42;

/** Miejsce w obrazku, w które trafia promień słońca przechodzący przez punkt `at` (vec3 w świecie). */
export const SHADE_UV = (at: string) => `${SHADOW_OF(at)} * vec2(0.5, -0.5) / shadeHalf + 0.5`;

export type StadiumShade = ReturnType<typeof createStadiumShade>;

export function createStadiumShade(renderer: THREE.WebGLRenderer) {
  const target = new THREE.WebGLRenderTarget(4, 4, {
    format: THREE.RedFormat,
    depthBuffer: false,
    samples: 4,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    anisotropy: 4,
  });
  const half = new THREE.Vector2(1, 1); // połowa boków obrazka w metrach; środek toru jest w (0, 0)
  const uniforms = { shadeMap: { value: target.texture }, shadeHalf: { value: half } };
  const camera = new THREE.Camera();
  const stage = silhouettes();

  /** Od teraz na ten materiał pada cień stadionu. Działa też dla materiałów, które mają już własny shader. */
  function receive(material: THREE.Material) {
    if (material.userData.stadiumShade || material instanceof THREE.MeshBasicMaterial) return;
    material.userData.stadiumShade = true;
    const own = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, r) => {
      own.call(material, shader, r);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 shadeHalf; varying vec2 vShade;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vec3 shadeAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vShade = ${SHADE_UV('shadeAt')};`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D shadeMap; varying vec2 vShade;')
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          vec2 beyond = abs(vShade - 0.5);
          float sunlit = mix(${GLOW}, 1.0, max(texture2D(shadeMap, vShade).r, step(0.499, max(beyond.x, beyond.y))));
          reflectedLight.directDiffuse *= sunlit;
          reflectedLight.directSpecular *= sunlit;`,
        );
    };
    material.customProgramCacheKey = () => `${key} cień stadionu`;
  }

  return {
    uniforms,
    receive,
    /**
     * Rysuje cień wysokich rzeczy ze stadionu `root` i wyłącza je z mapy cieni. Niskie i ruchome (`moving`)
     * zostają w mapie cieni, a cień stadionu na nie pada.
     */
    apply(cfg: Config, root: THREE.Object3D, moving: THREE.Object3D[], width: number) {
      const { straightLength, straightWidth, bendWidth } = cfg.track;
      const z = innerRadius(cfg) + Math.max(straightWidth, bendWidth) + MARGIN;
      half.set(straightLength / 2 + z, z);
      target.setSize(width, width / 2);
      const skip = new Set<THREE.Object3D>();
      for (const m of moving) m.traverse((o) => skip.add(o));
      root.updateMatrixWorld(true);
      const casters: THREE.Mesh[] = [];
      const others: THREE.Mesh[] = [];
      const box = new THREE.Box3();
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || !(o.castShadow || o.receiveShadow)) return;
        const tall = !o.receiveShadow && !skip.has(o) && box.setFromObject(o).max.y >= TALL;
        (tall ? casters : others).push(o);
      });
      for (const o of casters) o.castShadow = false;
      // trybuna z obrazka cieniowałaby samą siebie, a wysokie i niskie stopnie mają wspólny materiał
      const cast = new Set(casters.flatMap((o) => o.material));
      for (const m of new Set(others.flatMap((o) => o.material))) if (!cast.has(m)) receive(m);

      lookAlongSun(camera, 0, 0, half.x, half.y);
      stage.children = casters; // bez `add`, żeby nie zabrać ich ze stadionu
      const clear = renderer.getClearColor(new THREE.Color());
      const alpha = renderer.getClearAlpha();
      renderer.setClearColor(0xffffff, 1);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(stage, camera);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clear, alpha);
      stage.children = [];
    },
  };
}
