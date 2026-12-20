import * as THREE from 'three';
import type { Suit } from '../ui/riders';

/** Malowanie motocykla, osłony i nadruki. Wszyscy sponsorzy są zmyśleni. */
export interface Look {
  color: string; // kolor pola w biegu
  suit: Suit;
  env?: THREE.Texture; // otoczenie do odbić na chromie i lakierze
}

const SPONSORS = ['SZLAKA', 'BANDA TEAM', 'ŁUK PLUS', 'TAŚMA OIL', 'WIRAŻ'];
const sponsor = (suit: Suit, k = 0) => SPONSORS[(suit.number + k) % SPONSORS.length]!;

const lightness = (hex: string) => {
  const c = new THREE.Color(hex);
  return c.r * 0.3 + c.g * 0.6 + c.b * 0.1;
};
export const inkOn = (hex: string) => (lightness(hex) > 0.35 ? '#111111' : '#ffffff');

function canvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  draw(ctx);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, max: number, color: string) {
  ctx.fillStyle = color;
  ctx.font = `italic 900 ${size}px system-ui, sans-serif`;
  ctx.fillText(s, x, y, max);
}

/**
 * Nadruki kewlaru w jednej teksturze 2×2: numer na plecach, przód plastronu,
 * pionowy napis na udzie, naszywka na ramieniu.
 */
export function suitAtlas({ color, suit }: Look) {
  const ink = inkOn(color);
  return canvas(512, 512, (ctx) => {
    text(ctx, String(suit.number), 128, 132, 170, 220, ink);
    text(ctx, sponsor(suit), 128, 232, 40, 240, ink);
    text(ctx, sponsor(suit, 1), 384, 50, 52, 244, ink);
    text(ctx, String(suit.number), 384, 135, 120, 200, ink);
    text(ctx, sponsor(suit, 2), 384, 215, 40, 220, ink);
    ctx.save();
    ctx.translate(128, 384);
    ctx.rotate(-Math.PI / 2);
    text(ctx, sponsor(suit, 3), 0, 0, 84, 250, inkOn(suit.main));
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(284, 334, 200, 100);
    text(ctx, sponsor(suit, 4), 384, 386, 48, 180, '#111111');
  });
}

/**
 * Model jest cały szarobury, więc kolor i połysk części wyznacza ich położenie
 * (układ motocykla: +x przód, +y góra; liczby zmierzone na bike.glb).
 */
export function paintBikePart(mesh: THREE.Mesh, offset: THREE.Vector3, wheel: boolean, { color, suit, env }: Look) {
  const material = (mesh.material as THREE.MeshStandardMaterial).clone();
  material.envMap = env ?? null;
  material.envMapIntensity = 0.55;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      partOffset: { value: offset.clone() },
      frameColor: { value: new THREE.Color(suit.main) },
      trimColor: { value: new THREE.Color(suit.accent) },
      gateColor: { value: new THREE.Color(color) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 partOffset; varying vec3 vBike;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvBike = position${wheel ? '' : ' + partOffset'};`,
      );
    const zones = wheel
      ? `float r = length(vBike.xy);
         if (r > 0.29) { paint = vec3(0.012) + grain * 0.25; rough = 0.95; metal = 0.0; } // opona
         else if (r > 0.255) { paint = vec3(0.75, 0.52, 0.16); rough = 0.3; metal = 0.9; } // obręcz
         else { paint = vec3(0.62); rough = 0.35; metal = 0.9; } // szprychy i piasta`
      : `vec2 p = vBike.xy;
         float rearR = distance(p, vec2(-0.647, 0.349));
         float fork = seg(p, vec2(0.687, 0.349), vec2(0.43, 0.9));
         bool frame = seg(p, vec2(-0.27, 0.55), vec2(0.41, 0.89)) < 0.035
           || seg(p, vec2(0.43, 0.8), vec2(0.17, 0.42)) < 0.035
           || seg(p, vec2(-0.2, 0.6), vec2(-0.1, 0.24)) < 0.04
           || seg(p, vec2(-0.647, 0.349), vec2(-0.24, 0.57)) < 0.03
           || seg(p, vec2(-0.647, 0.349), vec2(0.0, 0.2)) < 0.03;
         bool exhaust = (p.y < 0.205 && p.y > 0.1 && p.x < 0.14) || seg(p, vec2(0.12, 0.17), vec2(0.2, 0.5)) < 0.04;
         if (p.y > 0.95) { // kierownica z czarnymi manetkami
           bool grip = abs(vBike.z) > 0.3;
           paint = grip ? vec3(0.015) : vec3(0.7); rough = grip ? 0.8 : 0.25; metal = grip ? 0.0 : 1.0;
         } else if (p.x < -0.27 && rearR > 0.355 && p.y > 0.42) { paint = frameColor; rough = 0.35; metal = 0.1; } // błotnik
         else if (p.x < -0.08 && p.x > -0.36 && p.y > 0.67 && p.y < 0.78) { paint = vec3(0.02); rough = 0.85; metal = 0.0; } // siodło
         else if (p.x > -0.46 && p.x < -0.25 && p.y > 0.38 && p.y < 0.63) { paint = vec3(0.03); rough = 0.6; metal = 0.3; } // puszka przy błotniku
         else if (exhaust) { paint = vec3(0.85, 0.83, 0.8); rough = 0.18; metal = 1.0; }
         else if (p.x > 0.07 && p.x < 0.37 && p.y > 0.59 && p.y < 0.82 && abs(vBike.z) < 0.14) { paint = gateColor; rough = 0.3; metal = 0.2; } // zbiornik
         else if (p.x > 0.3 && fork < 0.075) { paint = vec3(0.75); rough = 0.22; metal = 1.0; } // widelec
         else if (frame) { paint = trimColor; rough = 0.35; metal = 0.35; }
         else { paint = vec3(0.09) + grain * 0.9; rough = 0.5; metal = 0.8; } // silnik i osprzęt`;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 frameColor, trimColor, gateColor; varying vec3 vBike;
         float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return distance(p, a + d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
         float grain = dot(diffuseColor.rgb, vec3(0.33));
         vec3 paint; float rough; float metal;
         ${zones}
         diffuseColor.rgb = paint; roughnessFactor = rough; metalnessFactor = metal;`,
      );
  };
  // dwa różne shadery z jednego materiału
  material.customProgramCacheKey = () => (wheel ? 'bike-wheel' : 'bike-body');
  mesh.material = material;
}

/** Płaska osłona o zadanym obrysie; `mirror` odwraca napisy dla lewej strony. */
function panel(outline: [number, number][], map: THREE.Texture, mirror: boolean) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ShapeGeometry(shape);
  const box = new THREE.Box2().setFromPoints(shape.getPoints());
  const size = box.getSize(new THREE.Vector2());
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) - box.min.x) / size.x;
    uv.setXY(i, mirror ? 1 - u : u, (p.getY(i) - box.min.y) / size.y);
  }
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map, side: mirror ? THREE.BackSide : THREE.FrontSide }));
}

/** Boczne osłony tylnego koła. */
export function sidePanels({ color, suit }: Look) {
  const map = canvas(512, 256, (ctx) => {
    ctx.fillStyle = suit.main;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = suit.accent;
    ctx.fillRect(0, 196, 512, 22);
    ctx.fillStyle = color;
    ctx.fillRect(0, 218, 512, 38);
    ctx.fillRect(0, 0, 512, 26);
    text(ctx, sponsor(suit), 260, 90, 96, 440, inkOn(suit.main));
    text(ctx, sponsor(suit, 2), 270, 165, 46, 300, inkOn(suit.main));
  });
  const outline: [number, number][] = [[-0.77, 0.69], [-0.3, 0.74], [-0.04, 0.66], [-0.17, 0.43], [-0.42, 0.47], [-0.68, 0.55]];
  const group = new THREE.Group();
  for (const side of [1, -1]) {
    const mesh = panel(outline, map, side < 0);
    mesh.position.z = 0.178 * side;
    group.add(mesh);
  }
  return group;
}

/** Tablica na kierownicy; środek w (0, 0, 0), przodem w stronę +x. */
export function frontPlate({ color, suit }: Look) {
  const map = canvas(256, 224, (ctx) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 256, 224);
    text(ctx, sponsor(suit, 1), 128, 34, 38, 230, inkOn(color));
    text(ctx, String(suit.number), 128, 130, 140, 200, inkOn(color));
    ctx.fillStyle = suit.main;
    ctx.fillRect(0, 204, 256, 20);
  });
  const outline: [number, number][] = [[-0.17, 0.11], [-0.13, 0.13], [0.13, 0.13], [0.17, 0.11], [0.11, -0.11], [-0.11, -0.11]];
  const group = new THREE.Group();
  const front = panel(outline, map, false);
  const back = new THREE.Mesh(front.geometry, new THREE.MeshLambertMaterial({ color: suit.main, side: THREE.BackSide }));
  group.add(front, back);
  group.rotation.set(0, Math.PI / 2, 0);
  return group;
}
