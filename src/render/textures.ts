import * as THREE from 'three';

/*
 * Malowane na płótnie materiały stadionu: beton, cegła, siatka. Banda jest w fence.ts. Wygląd, nie symulacja: tu wolno używać Math.random.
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

/** Beton w płytach z zaciekami. */
export function concreteTexture() {
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = '#c9c8c3';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 46; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 20 + Math.random() * 60;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, Math.random() < 0.5 ? 'rgba(70,66,58,0.09)' : 'rgba(255,255,250,0.1)');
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

/** Panel ogrodzenia ze zgrzewanych drutów: gęste pionowe, rzadkie poziome. */
export function netTexture() {
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = 'rgba(150,155,160,0.9)';
    for (let x = 4; x < 256; x += 16) ctx.fillRect(x, 0, 2, 256);
    for (let y = 8; y < 256; y += 30) ctx.fillRect(0, y, 256, 3);
  });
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
        // pył z toru osiada nisko
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.93, 0.8, 0.67),
          (1.0 - smoothstep(0.0, 0.9, vSpot.y)) * grime(vSpot * 2.3) * 0.7);`,
      );
  };
  material.customProgramCacheKey = () => 'weathered';
  return material;
}
