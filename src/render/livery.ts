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

/*
 * Malowanie motocykla: jedna tekstura z widokiem z prawej, z lewej i z rozwiniętymi błotnikami.
 * Osłony biorą z niej kolor według swojego miejsca w motocyklu, więc wzór przechodzi z jednej na drugą.
 */
const SHEET = 768; // px
const VIEW = { x0: -1, x1: 0.75, y0: 0.15, y1: 0.95 }; // m: co widać z boku
const SCALE = SHEET / (VIEW.x1 - VIEW.x0); // px na metr
const ROW = (VIEW.y1 - VIEW.y0) * SCALE;
/** oś koła, promień błotnika, jego kąty [°], szerokość [m] i miejsce w teksturze [px]; jak w scripts/bike.py */
const FENDERS = [
  { x: -0.647, y: 0.34, r: 0.41, from: 42, to: 138, wide: 0.15, left: 0 },
  { x: 0.687, y: 0.362, r: 0.412, from: 52, to: 140, wide: 0.085, left: 400 },
];
const arcLength = (f: (typeof FENDERS)[number]) => ((f.to - f.from) / 180) * Math.PI * f.r * SCALE;

/** Miejsce w malowaniu dla punktu motocykla (x w przód, y w górę, z w prawo). */
export function liveryUv(x: number, y: number, z: number): [number, number] {
  for (const f of FENDERS) {
    const r = Math.hypot(x - f.x, y - f.y);
    const angle = (Math.atan2(y - f.y, x - f.x) * 180) / Math.PI;
    if (Math.abs(z) > f.wide / 2 + 0.004 || r < f.r - 0.05 || r > f.r + 0.006 || angle < f.from - 1 || angle > f.to + 1) continue;
    const along = f.left + ((f.to - angle) / (f.to - f.from)) * arcLength(f);
    return [along / SHEET, 1 - (2 * ROW + (z + f.wide / 2) * SCALE) / SHEET];
  }
  const across = (z >= 0 ? x - VIEW.x0 : VIEW.x1 - x) * SCALE;
  const down = (VIEW.y1 - y) * SCALE + (z >= 0 ? 0 : ROW);
  return [across / SHEET, 1 - down / SHEET];
}

/** obrysy osłony pod siodłem i zbiornika z boku; liczby jak w scripts/bike.py */
const UNDER_SEAT: [number, number][] = [[-0.53, 0.705], [-0.32, 0.708], [-0.1, 0.69], [-0.125, 0.585], [-0.2, 0.475], [-0.36, 0.435], [-0.52, 0.47], [-0.555, 0.59]];
const TANK: [number, number][] = [[0.405, 0.875], [0.395, 0.775], [0.3, 0.725], [0.17, 0.755], [0.05, 0.752], [0.22, 0.822]];

export function bikeLivery({ suit }: Look) {
  return canvas(SHEET, SHEET, (ctx) => {
    for (const side of [1, -1]) {
      // „połówki” na stroju: lewa strona w drugim kolorze, więc motocykl tak samo
      const swap = suit.pattern === 'halves' && side < 0;
      const main = swap ? suit.accent : suit.main;
      const accent = swap ? suit.main : suit.accent;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, side > 0 ? 0 : ROW, SHEET, ROW);
      ctx.clip();
      // odtąd rysujemy w metrach: s w prawo na obrazku, y w górę
      ctx.translate((side > 0 ? -VIEW.x0 : VIEW.x1) * SCALE, (side > 0 ? 0 : ROW) + VIEW.y1 * SCALE);
      ctx.scale(SCALE, -SCALE);
      const trace = (points: [number, number][], shrink = 1) => {
        const cx = points.reduce((sum, p) => sum + p[0], 0) / points.length;
        const cy = points.reduce((sum, p) => sum + p[1], 0) / points.length;
        const at = ([x, y]: [number, number]): [number, number] => [side * (cx + (x - cx) * shrink), cy + (y - cy) * shrink];
        const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const q = points.map(at);
        ctx.beginPath();
        ctx.moveTo(...mid(q[q.length - 1]!, q[0]!));
        q.forEach((p, i) => ctx.quadraticCurveTo(...p, ...mid(p, q[(i + 1) % q.length]!)));
        ctx.closePath();
      };
      const area = (color: string, points: [number, number][]) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        points.forEach(([x, y], i) => (i ? ctx.lineTo(side * x, y) : ctx.moveTo(side * x, y)));
        ctx.fill();
      };
      const label = (value: string, x: number, y: number, size: number, max: number, color: string, tilt = 0) => {
        ctx.save();
        ctx.translate(side * x, y);
        ctx.rotate(side * tilt);
        ctx.scale(1 / SCALE, -1 / SCALE);
        text(ctx, value, 0, 0, size * SCALE, max * SCALE, color);
        ctx.restore();
      };

      area(main, [[-2, -1], [2, -1], [2, 2], [-2, 2]]);
      // wzór stroju przeniesiony na osłony
      if (suit.pattern === 'stripes') for (let k = 0; k < 14; k++) area(accent, [[-1 + k * 0.14, 0], [-0.945 + k * 0.14, 0], [-0.645 + k * 0.14, 1], [-0.7 + k * 0.14, 1]]);
      else if (suit.pattern === 'chevron') {
        // dwa szewrony na tylnym końcu osłony i zbiornika, za napisem
        for (const k of [0, 0.04]) {
          area(accent, [[-0.6 + k, 0.4], [-0.575 + k, 0.4], [-0.515 + k, 0.58], [-0.575 + k, 0.76], [-0.6 + k, 0.76], [-0.54 + k, 0.58]]);
          area(accent, [[0.05 + k, 0.7], [0.07 + k, 0.7], [0.12 + k, 0.775], [0.07 + k, 0.85], [0.05 + k, 0.85], [0.1 + k, 0.775]]);
        }
      } else {
        area(accent, [[-0.6, 0.4], [-0.1, 0.52], [-0.1, 0.565], [-0.6, 0.5]]);
        area(accent, [[0.02, 0.7], [0.45, 0.79], [0.45, 0.83], [0.02, 0.745]]);
        area(accent, [[0.18, 0.1], [0.4, 0.42], [0.4, 0.5], [0.18, 0.2]]);
      }
      // pole pod napisem i cienka linia wzdłuż krawędzi
      if (suit.pattern !== 'chevron') {
        area(main, [[-0.515, 0.585], [-0.135, 0.605], [-0.12, 0.69], [-0.515, 0.69]]);
        area(main, [[0.16, 0.72], [0.38, 0.77], [0.38, 0.86], [0.16, 0.8]]);
      }
      for (const outline of [UNDER_SEAT, TANK]) {
        trace(outline, 0.9);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 0.005;
        ctx.stroke();
      }
      label(sponsor(suit), -0.3, 0.632, 0.066, 0.3, inkOn(main), 0.04);
      if (suit.pattern === 'chevron') label(sponsor(suit, 4), -0.33, 0.515, 0.034, 0.2, inkOn(main), 0.1);
      label(sponsor(suit, 3), 0.27, 0.79, 0.036, 0.2, inkOn(main), 0.25);
      ctx.restore();
    }
    // błotniki: pas przez środek i napis czytany od tyłu
    for (const f of FENDERS) {
      const long = arcLength(f);
      const wide = f.wide * SCALE;
      ctx.fillStyle = suit.main;
      ctx.fillRect(f.left - 6, 2 * ROW, long + 12, wide + 6);
      ctx.fillStyle = suit.accent;
      ctx.fillRect(f.left - 6, 2 * ROW + wide * 0.12, long + 12, wide * 0.045);
      ctx.fillRect(f.left - 6, 2 * ROW + wide * 0.835, long + 12, wide * 0.045);
      ctx.save();
      ctx.translate(f.left + long * 0.3, 2 * ROW + wide / 2);
      ctx.rotate(Math.PI / 2);
      text(ctx, sponsor(suit), 0, 0, wide * 0.3, wide * 0.6, inkOn(suit.main));
      ctx.restore();
    }
  });
}

/** Szlaka na tym, co kolorujemy obrazkiem: kropki i zacieki w kolorze toru. */
function splash(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  for (let i = 0; i < amount; i++) {
    const size = 0.6 + Math.random() ** 4 * w * 0.022;
    ctx.fillStyle = `rgba(${142 + Math.random() * 30}, ${116 + Math.random() * 24}, ${92 + Math.random() * 20}, ${0.35 + Math.random() * 0.5})`;
    ctx.beginPath();
    ctx.ellipse(Math.random() * w, h * (1 - Math.random() ** 1.6), size, size * (0.8 + Math.random()), 0, 0, 7);
    ctx.fill();
  }
}

/** Płaska osłona o zadanym obrysie. */
function panel(outline: [number, number][], map: THREE.Texture) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ShapeGeometry(shape);
  const box = new THREE.Box2().setFromPoints(shape.getPoints());
  const size = box.getSize(new THREE.Vector2());
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) - box.min.x) / size.x;
    uv.setXY(i, u, (p.getY(i) - box.min.y) / size.y);
  }
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map }));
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
    splash(ctx, 256, 224, 130);
  });
  const outline: [number, number][] = [[-0.17, 0.11], [-0.13, 0.13], [0.13, 0.13], [0.17, 0.11], [0.11, -0.11], [-0.11, -0.11]];
  const group = new THREE.Group();
  const front = panel(outline, map);
  const back = new THREE.Mesh(front.geometry, new THREE.MeshLambertMaterial({ color: suit.main, side: THREE.BackSide }));
  group.add(front, back);
  group.rotation.set(0, Math.PI / 2, 0);
  return group;
}
