import * as THREE from 'three';

/*
 * Drzewa jako obrazy zwrócone do kamery: po dwa trójkąty, wszystkie w jednym wywołaniu rysowania.
 * Obrazy (public/textures/trees.webp) renderuje z prawdziwych gałęzi i liści scripts/trees.py.
 */

/** Komórki arkusza po kolei: wysokość w metrach (jak KINDS w scripts/trees.py; krzak jest w grze o połowę niższy). */
const HEIGHTS = [13, 12, 15, 13, 16, 15, 11, 5];
/** Igły pochłaniają dużo światła; bez rozjaśnienia świerki pod słońce są czarne. */
const GAIN = [1.1, 1.1, 1.2, 1, 1.9, 1.4, 1, 1.1];
const COLS = 4;
const ROWS = 2;

export const enum Tree {
  Oak,
  Lime,
  Elm,
  Birch,
  Spruce,
  Pine,
  Maple,
  Bush,
}

export interface Planted {
  x: number;
  y: number;
  z: number;
  kind: Tree;
  /** mnożnik wysokości */
  size: number;
  /** jasność liści, około 1 */
  tint: number;
}

let sheet: THREE.Texture | undefined;
function treeSheet() {
  if (sheet) return sheet;
  sheet = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/trees.webp`);
  // przemnożone przez krycie, żeby mipmapy nie dawały ciemnych obwódek; shader dzieli z powrotem
  sheet.premultiplyAlpha = true;
  sheet.anisotropy = 4;
  return sheet;
}

function treeMaterial() {
  const material = new THREE.MeshLambertMaterial({ map: treeSheet(), alphaTest: 0.4, alphaToCoverage: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 spot; // miejsce i wysokość
        attribute vec3 look; // komórka, odbicie w poziomie, jasność
        varying float vTint;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vTint = look.z;
        vec2 cell = vec2(mod(look.x, ${COLS}.0), ${ROWS - 1}.0 - floor(look.x / ${COLS}.0));
        vMapUv = (cell + vec2(mix(uv.x, 1.0 - uv.x, look.y), uv.y)) / vec2(${COLS}.0, ${ROWS}.0);`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `vec3 toEye = normalize(vec3(cameraPosition.x - spot.x, 0.0, cameraPosition.z - spot.z));
        vec3 across = vec3(toEye.z, 0.0, -toEye.x);
        // korona świeci jak bryła, a nie jak tablica: jaśniejsza od strony słońca i u góry
        vec3 objectNormal = normalize(across * position.x * 2.2 + vec3(0.0, position.y * 1.5 - 0.25, 0.0) + toEye * 0.55);`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = spot.xyz + (across * position.x + vec3(0.0, position.y, 0.0)) * spot.w;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTint;')
      .replace(
        '#include <map_fragment>',
        `vec4 leaf = texture2D(map, vMapUv);
        vec2 texel = fwidth(vMapUv) * vec2(textureSize(map, 0));
        // z daleka liście uśredniają się z prześwitami; bez tego korony by rzedły
        float thicken = 1.0 + 0.22 * max(0.0, log2(max(texel.x, texel.y)));
        diffuseColor = vec4(pow(leaf.rgb / max(leaf.a, 0.02), vec3(2.2)) * vTint * diffuse, min(1.0, leaf.a * thicken));`,
      );
  };
  material.customProgramCacheKey = () => 'drzewa';
  return material;
}

export function plant(trees: Planted[]) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = trees.length;
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(Float32Array.from(trees.flatMap((t) => [t.x, t.y, t.z, HEIGHTS[t.kind]! * t.size])), 4));
  g.setAttribute('look', new THREE.InstancedBufferAttribute(Float32Array.from(trees.flatMap((t) => [t.kind, Math.random() < 0.5 ? 0 : 1, t.tint * GAIN[t.kind]!])), 3));
  const mesh = new THREE.Mesh(g, treeMaterial());
  mesh.frustumCulled = false; // rosną dookoła całego stadionu
  return mesh;
}
