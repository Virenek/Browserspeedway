import * as THREE from 'three';
import type { Suit } from '../ui/riders';

/** Malowanie motocykla, osłony i nadruki. Wszyscy sponsorzy są zmyśleni. */
export interface Look {
  color: string; // kolor pola w biegu, widoczny tylko na kasku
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
 * pionowy napis na udzie, naszywka na ramieniu. Plecy i przód leżą na plastronie w kontrastowym kolorze.
 */
export function suitAtlas({ suit }: Look) {
  const ink = inkOn(inkOn(suit.main));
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

/** Barwy zawodnika na częściach modelu; nazwy materiałów pochodzą z scripts/bike.py. */
export function paintBike(model: THREE.Object3D, { suit, env }: Look) {
  const paints: Record<string, string> = { tank: suit.main };
  const painted = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    let material = painted.get(o.material);
    if (!material) {
      material = (o.material as THREE.MeshStandardMaterial).clone();
      const paint = paints[material.name];
      if (paint) material.color.set(paint);
      material.envMap = env ?? null;
      material.envMapIntensity = 0.55;
      painted.set(o.material, material);
    }
    o.material = material;
  });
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

/** Owalne znaczki sponsora na panelach pod siodłem; położenie jak w scripts/bike.py. */
export function sidePanels({ suit }: Look) {
  const map = canvas(256, 160, (ctx) => {
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 0, 256, 160);
    text(ctx, sponsor(suit), 128, 82, 46, 200, suit.main);
  });
  const outline = Array.from({ length: 24 }, (_, i): [number, number] => {
    const a = (i / 24) * Math.PI * 2;
    return [-0.235 + 0.08 * Math.cos(a), 0.64 + 0.045 * Math.sin(a)];
  });
  const group = new THREE.Group();
  for (const side of [1, -1]) {
    const mesh = panel(outline, map, side < 0);
    mesh.position.z = 0.0895 * side;
    group.add(mesh);
  }
  return group;
}

/** Tablica na kierownicy; środek w (0, 0, 0), przodem w stronę +x. */
export function frontPlate({ suit }: Look) {
  const map = canvas(256, 224, (ctx) => {
    ctx.fillStyle = suit.main;
    ctx.fillRect(0, 0, 256, 224);
    text(ctx, sponsor(suit, 1), 128, 34, 38, 230, inkOn(suit.main));
    text(ctx, String(suit.number), 128, 130, 140, 200, inkOn(suit.main));
    ctx.fillStyle = suit.accent;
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
