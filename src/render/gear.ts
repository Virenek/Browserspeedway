import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shale } from './surface';

/*
 * Lakier, metal, guma i kask w jednym materiale: kolor, połysk i ilość brudu niesie wierzchołek.
 * Dzięki temu cały motocykl rysuje się kilkoma wywołaniami zamiast ponad dwudziestu, a brud z toru
 * kosztuje tylko trochę szumu w shaderze.
 */

export interface Finish {
  /** kolor liniowy */
  color: THREE.Color;
  metal: number;
  rough: number;
  /** 0–1: ile szlaki przywarło */
  grime: number;
  /** 1: kolor z tekstury malowania */
  livery?: number;
  uv?: [number, number];
}

type Choose = (name: string, x: number, y: number, z: number, source: THREE.MeshStandardMaterial) => Finish;

const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);

/** Dopisuje wierzchołkom wykończenie; geometria wspólna zostaje wspólna, nowe są tylko te atrybuty. */
function finish(source: THREE.BufferGeometry, name: string, material: THREE.MeshStandardMaterial, choose: Choose) {
  const g = new THREE.BufferGeometry();
  const at = source.getAttribute('position');
  g.setIndex(source.index);
  g.setAttribute('position', at);
  g.setAttribute('normal', source.getAttribute('normal'));
  const ao = source.getAttribute('color'); // cieniowanie zakamarków wypalone w modelu, jeśli je ma
  const paint = new Uint8Array(at.count * 4);
  const skin = new Uint8Array(at.count * 4);
  const uv = new Uint16Array(at.count * 2);
  for (let i = 0; i < at.count; i++) {
    const f = choose(name, at.getX(i), at.getY(i), at.getZ(i), material);
    // pierwiastek: ciemne kolory nie tracą odcienia w ośmiu bitach
    paint.set([byte(Math.sqrt(f.color.r)), byte(Math.sqrt(f.color.g)), byte(Math.sqrt(f.color.b)), byte(f.grime)], i * 4);
    skin.set([byte(f.metal), byte(f.rough), byte(f.livery ?? 0), ao ? byte(ao.getX(i)) : 255], i * 4);
    if (f.uv) uv.set([f.uv[0] * 65535, f.uv[1] * 65535], i * 2);
  }
  g.setAttribute('paint', new THREE.BufferAttribute(paint, 4, true));
  g.setAttribute('skin', new THREE.BufferAttribute(skin, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  return g;
}

/** Zamienia siatki leżące wprost w `node` na jedną. */
export function fuse(node: THREE.Object3D, choose: Choose, material: THREE.Material) {
  const parts = node.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh);
  const merged = mergeGeometries(
    parts.map((p) => {
      const source = p.material as THREE.MeshStandardMaterial;
      return finish(p.geometry, source.name, source, choose);
    }),
  );
  if (!merged) throw new Error(`Części ${node.name} mają różne atrybuty`);
  node.remove(...parts);
  const mesh = new THREE.Mesh(merged, material);
  node.add(mesh);
  return mesh;
}

export const NOISE = /* glsl */ `
  float gearHash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float gearNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(gearHash(i), gearHash(i + vec3(1, 0, 0)), f.x), mix(gearHash(i + vec3(0, 1, 0)), gearHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(gearHash(i + vec3(0, 0, 1)), gearHash(i + vec3(1, 0, 1)), f.x), mix(gearHash(i + vec3(0, 1, 1)), gearHash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }`;

/** Niebo zahacza o krawędzie sprzętu i stroju, dzięki czemu ciemne części nie zlewają się w jedną plamę. */
export const RIM = /* glsl */ `
  float rim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
  rim *= rim * rim * (0.5 + 0.5 * dot(normal, viewMatrix[1].xyz));
  reflectedLight.indirectDiffuse += vec3(0.075, 0.087, 0.105) * rim;`;

/** Szlaka przyschnięta na sprzęcie i stroju: ta z toru, ale ciemniejsza. */
export const DIRT = shale(0.55, 0.62);

/** Malowanie liczone w shaderze zamiast z tekstury; kod ustawia `vec3 c` z położenia `vAt`. */
export interface Painted {
  key: string;
  uniforms: Record<string, THREE.IUniform>;
  declare: string;
  code: string;
}

export function gearMaterial(env: THREE.Texture | undefined, livery: THREE.Texture | null, painted?: Painted) {
  const material = new THREE.MeshStandardMaterial({ envMap: env ?? null, side: THREE.DoubleSide, shadowSide: THREE.BackSide });
  material.name = 'sprzet';
  if (livery) material.userData.atlas = livery; // zwalnia ją disposeBike
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { livery: { value: livery }, dirt: { value: DIRT } }, painted?.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 paint; attribute vec4 skin;
        varying vec4 vPaint; varying vec4 vSkin; varying vec3 vAt; varying vec2 vLivery;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPaint = vec4(paint.rgb * paint.rgb, paint.a); vSkin = skin; vAt = position; vLivery = uv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D livery; uniform vec3 dirt;
        varying vec4 vPaint; varying vec4 vSkin; varying vec3 vAt; varying vec2 vLivery;
        ${NOISE}
        ${painted?.declare ?? ''}`,
      )
      .replace(
        '#include <color_fragment>',
        `vec3 c = vPaint.rgb;
        if (vSkin.z > 0.5) { ${painted?.code ?? (livery ? 'c = texture2D(livery, vLivery).rgb;' : '')} }
        diffuseColor.rgb = c;
        // cienka warstwa kurzu wszędzie, a przyschnięte błoto płatami i kropkami
        float spots = gearNoise(vAt * 31.0) * 0.55 + gearNoise(vAt * 140.0) * 0.45;
        float mud = min(0.92, vPaint.a * (0.35 + 0.65 * smoothstep(0.82 - vPaint.a * 0.75, 1.0 - vPaint.a * 0.3, spots)));
        diffuseColor.rgb = mix(diffuseColor.rgb, dirt * (0.7 + 0.5 * spots), mud);`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vSkin.y, 0.95, mud);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSkin.x * (1.0 - mud);')
      // w zakamarki dochodzi mało nieba i odbić, a słońce tylko trochę słabsze
      .replace(
        '#include <aomap_fragment>',
        `reflectedLight.indirectDiffuse *= vSkin.w;
        reflectedLight.indirectSpecular *= vSkin.w * vSkin.w;
        reflectedLight.directDiffuse *= 0.6 + 0.4 * vSkin.w;
        reflectedLight.directSpecular *= vSkin.w;
        ${RIM}`,
      )
      // światło nieba daje już lampa półkulista; z otoczenia bierzemy same odbicia, inaczej kolory blakną
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', ''));
  };
  material.customProgramCacheKey = () => `sprzet ${painted?.key ?? !!livery}`;
  return material;
}
