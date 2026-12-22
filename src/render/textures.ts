import * as THREE from 'three';

/*
 * Malowane na płótnie materiały stadionu: banda z reklamami, beton, cegła, blacha, siatka.
 * Nazwy firm na reklamach są zmyślone. Wygląd, nie symulacja: tu wolno używać Math.random.
 */

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Drobne ciapki: ziarno betonu, brud, odpryski. */
function speckle(ctx: CanvasRenderingContext2D, count: number, colors: string[], size: number, area = ctx.canvas) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)]!;
    const r = Math.random() * size + 0.5;
    ctx.fillRect(Math.random() * area.width, Math.random() * area.height, r, r);
  }
}

const ADS: [text: string, background: string, ink: string][] = [
  ['ŻUŻEL', '#f4f4f2', '#c3272b'],
  ['SJENIT-BUD', '#14448f', '#ffffff'],
  ['METANOL+', '#f2c200', '#17171a'],
  ['speedwaygame.pl', '#f4f4f2', '#14448f'],
  ['ŁUK OPONY', '#17171a', '#f2c200'],
  ['BANDA ENERGIA', '#c3272b', '#ffffff'],
  ['PIEKARNIA WIRAŻ', '#f4f4f2', '#1f7a3f'],
  ['TAŚMA TRANS', '#1f7a3f', '#ffffff'],
];
export const FENCE_PANELS = ADS.length;

/** Dmuchana banda: segmenty z reklamami, szwy, wybrzuszenia i błoto ze szprycy u dołu. */
export function fenceTexture() {
  const w = 256;
  const h = 128;
  return paint(w * ADS.length, h, (ctx) => {
    ADS.forEach(([text, background, ink], i) => {
      const x = i * w;
      ctx.fillStyle = background;
      ctx.fillRect(x, 0, w, h);
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let size = 46;
      do ctx.font = `italic 900 ${size--}px system-ui, sans-serif`;
      while (ctx.measureText(text).width > w - 28);
      ctx.fillText(text, x + w / 2, h * 0.5);
      // poduszka jest wypukła: rozjaśniona góra, cień pod spodem i przy szwach
      const bulge = ctx.createLinearGradient(0, 0, 0, h);
      bulge.addColorStop(0, 'rgba(0,0,0,0.25)');
      bulge.addColorStop(0.25, 'rgba(255,255,255,0.16)');
      bulge.addColorStop(0.6, 'rgba(0,0,0,0)');
      bulge.addColorStop(1, 'rgba(0,0,0,0.3)');
      ctx.fillStyle = bulge;
      ctx.fillRect(x, 0, w, h);
      for (const edge of [x, x + w - 14]) {
        const seam = ctx.createLinearGradient(edge, 0, edge + 14, 0);
        const inner = edge === x ? 0 : 1;
        seam.addColorStop(inner, 'rgba(0,0,0,0.45)');
        seam.addColorStop(1 - inner, 'rgba(0,0,0,0)');
        ctx.fillStyle = seam;
        ctx.fillRect(edge, 0, 14, h);
      }
    });
    // szpryca: im niżej, tym gęściej
    for (let i = 0; i < 9000; i++) {
      const low = Math.random() ** 2.6;
      ctx.fillStyle = `rgba(${110 + Math.random() * 40},${62 + Math.random() * 20},40,${0.25 + Math.random() * 0.45})`;
      const r = 1 + Math.random() * 2.5;
      ctx.fillRect(Math.random() * w * ADS.length, h * (1 - low * 0.85) - r, r, r);
    }
  });
}

/** Beton w płytach z zaciekami. */
export function concreteTexture() {
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = '#c9c8c3';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 8 + Math.random() * 34;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, Math.random() < 0.5 ? 'rgba(70,66,58,0.16)' : 'rgba(255,255,250,0.14)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = 'rgba(60,56,50,0.1)';
      ctx.fillRect(Math.random() * 256, 0, 1 + Math.random() * 3, 40 + Math.random() * 160);
    }
    speckle(ctx, 3500, ['rgba(40,38,34,0.28)', 'rgba(255,255,255,0.3)'], 1.5);
    ctx.fillStyle = 'rgba(40,38,34,0.4)';
    ctx.fillRect(0, 0, 2, 256);
    ctx.fillRect(0, 0, 256, 2);
  });
}

/** Mur z cegły klinkierowej; kolor nadaje materiał. */
export function brickTexture() {
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = '#cfc9bd';
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 16; row++) {
      for (let i = -1; i < 8; i++) {
        const shade = 150 + Math.random() * 90;
        ctx.fillStyle = `rgb(${shade},${shade * 0.56},${shade * 0.44})`;
        ctx.fillRect(i * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14);
      }
    }
    speckle(ctx, 2000, ['rgba(0,0,0,0.2)', 'rgba(255,255,255,0.15)'], 2);
  });
}

/** Siatka ochronna: cienkie, plecione oczka. */
export function netTexture() {
  const t = paint(128, 128, (ctx) => {
    ctx.strokeStyle = '#aeb3ba';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let k = -128; k <= 256; k += 32) {
      ctx.moveTo(k, 0);
      ctx.lineTo(k + 128, 128);
      ctx.moveTo(k, 0);
      ctx.lineTo(k - 128, 128);
    }
    ctx.stroke();
  });
  return t;
}

/**
 * Patyna dla jednobarwnych klocków: nierówny odcień, ziarno i kurz przy ziemi.
 * Liczona z położenia w świecie, więc nie potrzebuje uv i działa na posklejanej siatce.
 */
export function weathered<M extends THREE.Material>(material: M): M {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 spot = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          spot = instanceMatrix * spot;
        #endif
        vSpot = (modelMatrix * spot).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSpot;
        float grime(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float n = dot(i, vec3(1.0, 57.0, 113.0));
          vec4 a = fract(sin(vec4(n, n + 1.0, n + 57.0, n + 58.0)) * 43758.5453);
          vec4 b = fract(sin(vec4(n + 113.0, n + 114.0, n + 170.0, n + 171.0)) * 43758.5453);
          vec4 m = mix(a, b, f.z);
          return mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb *= 0.84 + 0.2 * grime(vSpot * 0.9) + 0.12 * grime(vSpot * 7.0);
        // rdzawy pył z toru osiada nisko
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.9, 0.66, 0.5),
          (1.0 - smoothstep(0.0, 0.9, vSpot.y)) * grime(vSpot * 2.3) * 0.7);`,
      );
  };
  material.customProgramCacheKey = () => 'weathered';
  return material;
}
