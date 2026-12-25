import * as THREE from 'three';
import type { Suit } from '../ui/riders';
import { drawMark, type Mark } from './mark';
import type { StadiumShade } from './stadiumShade';

/** Malowanie motocykla, osłony i nadruki. Wszyscy sponsorzy są zmyśleni. */
export interface Look {
  color: string; // kolor pola w biegu: kask i plastron
  suit: Suit;
  env?: THREE.Texture; // otoczenie do odbić na chromie i lakierze
  paintScale?: number; // ułamek pełnej rozdzielczości malowania
  shade?: StadiumShade; // na torze: cień dachu i trybun
}

const SPONSORS = ['SZLAKA', 'BANDA TEAM', 'ŁUK PLUS', 'TAŚMA OIL', 'WIRAŻ'];
/** W Profilu numer jest dowolny, dopóki trwa wpisywanie: ujemny albo z ułamkiem też musi na coś wskazać. */
const pick = <T>(list: T[], n: number): T => list[Math.abs(Math.trunc(n) || 0) % list.length]!;
const sponsor = (suit: Suit, k = 0) => pick(SPONSORS, suit.number + k);

const lightness = (hex: string) => {
  const c = new THREE.Color(hex);
  return c.r * 0.3 + c.g * 0.6 + c.b * 0.1;
};
export const inkOn = (hex: string) => (lightness(hex) > 0.35 ? '#111111' : '#ffffff');

/** `scale` zmniejsza sam obrazek; rysuje się zawsze w tych samych jednostkach `w` × `h`. */
function canvas(w: number, h: number, scale: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext('2d')!;
  ctx.scale(c.width / w, c.height / h);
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

/** Miejsca napisów stroju w teksturze: [lewo, góra, szerokość, wysokość] w px; rozmieszcza je suit.ts. */
export const PRINTS = {
  w: 1024,
  h: 512,
  at: {
    back: [0, 0, 320, 400],
    chest: [320, 0, 288, 288],
    thigh: [608, 0, 416, 86],
    shin: [608, 86, 416, 100],
    shoulder: [608, 186, 216, 120],
    forearm: [824, 186, 200, 74],
    leg: [824, 260, 200, 100],
    waist: [0, 400, 320, 80],
    badge: [320, 288, 128, 128],
  } satisfies Record<string, [number, number, number, number]>,
};

/** Napisy na stroju: plastron w kolorze kasku, pionowe napisy na nogawkach, rękawy i naszywki. */
export function suitAtlas({ color, suit, paintScale = 1 }: Look) {
  const vest = inkOn(color);
  const main = inkOn(suit.main);
  const accent = inkOn(suit.accent);
  const white = '#ffffff'; // napis wprost na tkaninie: kolor daje mu suit.ts, bo w „połówkach” tło ma po lewej inne
  return canvas(PRINTS.w, PRINTS.h, paintScale, (ctx) => {
    /** rysuje w układzie z zerem w środku prostokąta */
    const at = (name: keyof typeof PRINTS.at, draw: (w: number, h: number) => void) => {
      const [left, top, w, h] = PRINTS.at[name];
      ctx.save();
      ctx.translate(left + w / 2, top + h / 2);
      draw(w, h);
      ctx.restore();
    };
    /** naszywka z ramką */
    const patch = (w: number, h: number, back: string, edge: string) => {
      ctx.fillStyle = edge;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = back;
      ctx.fillRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10);
    };
    at('back', () => {
      text(ctx, sponsor(suit, 1), 0, -160, 50, 250, vest);
      text(ctx, String(suit.number), 0, -30, 210, 270, vest);
      ctx.translate(0, 118);
      patch(270, 70, vest, vest);
      text(ctx, sponsor(suit), 0, 3, 50, 240, inkOn(vest));
    });
    at('chest', () => {
      patch(264, 92, vest, vest);
      text(ctx, sponsor(suit), 0, 4, 62, 236, inkOn(vest));
      text(ctx, sponsor(suit, 2), 0, -92, 38, 220, vest);
      text(ctx, String(suit.number), 0, 96, 78, 130, vest);
    });
    at('thigh', (w) => text(ctx, sponsor(suit, 3), 0, 4, 78, w - 16, white));
    at('shin', (w, h) => {
      patch(w - 12, h - 14, accent, accent);
      text(ctx, sponsor(suit, 4), 0, 4, 72, w - 50, inkOn(accent));
    });
    at('shoulder', (w) => {
      const ink = suit.pattern === 'halves' ? white : accent;
      patch(w - 8, 84, ink, ink);
      text(ctx, sponsor(suit, 2), 0, 4, 54, w - 34, inkOn(ink));
    });
    at('forearm', (w) => text(ctx, sponsor(suit), 0, 4, 58, w - 8, white));
    at('leg', (w) => {
      patch(w - 8, 80, '#eceae4', '#141517');
      ctx.font = '900 42px system-ui, sans-serif';
      drawMark(ctx, 'wedge', -w / 2 + 34, 0, 17, '#b8342b');
      ctx.fillStyle = '#141517';
      ctx.fillText('DEFLEKTOR', 20, 3, w - 74);
    });
    at('waist', (w) => {
      patch(w - 20, 66, main, main);
      text(ctx, sponsor(suit, 1), 0, 4, 54, w - 60, inkOn(main));
    });
    at('badge', () => {
      for (const [r, fill] of [[60, '#141517'], [53, '#eceae4']] as const) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, 7);
        ctx.fill();
      }
      drawMark(ctx, 'ring', 0, 0, 26, '#23569c');
    });
  });
}

/*
 * Malowanie motocykla: jedna tekstura z prawym i lewym bokiem, rozwiniętymi błotnikami, tarczą tylnego koła
 * i naklejką na tłumiku. Osłony biorą z niej kolor według swojego miejsca w motocyklu.
 */
const VIEW = { x0: -0.82, x1: 0.46, y1: 0.93 }; // m: co widać z boku
const SCALE = 1024 / (VIEW.x1 - VIEW.x0); // px na metr
/** Prawy bok ma jedną wielką planszę, lewy tylko małe panele, więc wystarcza mu niższy pas tekstury [px]. */
const RIGHT = { top: 0, h: (VIEW.y1 - 0.35) * SCALE };
const LEFT = { top: RIGHT.h, h: (VIEW.y1 - 0.57) * SCALE };
/** oś koła, promień błotnika, jego kąty [°], szerokość [m] i miejsce w teksturze [px]; jak w scripts/bike.py */
const FENDERS = [
  { x: -0.647, y: 0.34, r: 0.408, from: 74, to: 147, wide: 0.168, left: 4 },
  { x: 0.687, y: 0.362, r: 0.408, from: 60, to: 156, wide: 0.102, left: 440 },
];
const FENDER_TOP = LEFT.top + LEFT.h + 4;
const DISC = { r: 0.24, half: 134, x: 138, y: FENDER_TOP + 0.168 * SCALE + 140 };
const SHEET = { w: 1024, h: Math.ceil(DISC.y + DISC.half + 4) }; // px
/** oś tłumika od przodu do tyłu [m] i jego promień */
const CAN = { x: -0.315, y: 0.229, dx: -0.43, dy: 0.121, r: 0.043, left: 440, top: FENDER_TOP + 0.102 * SCALE + 12 };
const CAN_LONG = Math.hypot(CAN.dx, CAN.dy);
const arcLength = (f: (typeof FENDERS)[number]) => ((f.to - f.from) / 180) * Math.PI * f.r * SCALE;

export type Painted = 'tank' | 'fender' | 'disc' | 'silencer';
export const PAINTED = new Set<string>(['tank', 'fender', 'disc', 'silencer'] satisfies Painted[]);

/** Miejsce w malowaniu dla punktu motocykla (x w przód, y w górę, z w prawo); tarcza liczy od osi koła. */
export function liveryUv(part: Painted, x: number, y: number, z: number): [number, number] {
  const at = (px: number, py: number): [number, number] => [THREE.MathUtils.clamp(px / SHEET.w, 0, 1), THREE.MathUtils.clamp(1 - py / SHEET.h, 0, 1)];
  if (part === 'fender') {
    const f = FENDERS[x < 0 ? 0 : 1]!;
    const angle = (Math.atan2(y - f.y, x - f.x) * 180) / Math.PI;
    return at(f.left + ((f.to - angle) / (f.to - f.from)) * arcLength(f), FENDER_TOP + (z + f.wide / 2) * SCALE);
  }
  if (part === 'disc') return at(DISC.x + (x / DISC.r) * DISC.half, DISC.y - (y / DISC.r) * DISC.half);
  if (part === 'silencer') {
    const [px, py] = [x - CAN.x, y - CAN.y];
    const along = (px * CAN.dx + py * CAN.dy) / CAN_LONG;
    const up = (py * -CAN.dx + px * CAN.dy) / CAN_LONG;
    return at(CAN.left + (CAN_LONG - along) * SCALE, CAN.top + (CAN.r - up) * SCALE);
  }
  return at((z >= 0 ? x - VIEW.x0 : VIEW.x1 - x) * SCALE, (VIEW.y1 - y) * SCALE + (z >= 0 ? RIGHT : LEFT).top);
}

type P = [number, number];
/** obrysy osłon z boku; liczby jak w scripts/bike.py */
const BOARD: P[] = [[0.425, 0.905], [0.432, 0.8], [0.36, 0.62], [0.3, 0.525], [0.06, 0.55], [-0.1, 0.475], [-0.165, 0.362], [-0.585, 0.372], [-0.715, 0.7], [-0.7, 0.752], [-0.46, 0.735], [-0.25, 0.7], [-0.06, 0.725], [0.16, 0.815]];
const PANEL: P[] = [[-0.7, 0.745], [-0.64, 0.665], [-0.42, 0.6], [-0.17, 0.585], [-0.075, 0.655], [-0.25, 0.7], [-0.46, 0.735]];
const TANK: P[] = [[0.425, 0.905], [0.432, 0.8], [0.36, 0.655], [0.27, 0.6], [0.08, 0.615], [-0.045, 0.655], [-0.055, 0.735], [0.16, 0.815]];
const BOLTS: Record<1 | -1, P[]> = {
  1: [[-0.685, 0.712], [-0.572, 0.395], [-0.18, 0.388], [0.045, 0.572], [0.31, 0.553], [0.397, 0.865]],
  [-1]: [[-0.655, 0.722], [-0.12, 0.652], [-0.02, 0.678], [0.345, 0.672], [0.397, 0.865]],
};

const shade = (hex: string, k: number) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();

/** Jaśniejszy odcień: `k` drogi do bieli. */
const tint = (hex: string, k: number) => '#' + new THREE.Color(hex).lerp(new THREE.Color(1, 1, 1), k * 0.35).getHexString();

export function bikeLivery({ suit, paintScale = 1 }: Look) {
  const c = canvas(SHEET.w, SHEET.h, paintScale, (ctx) => {
    for (const side of [1, -1] as const) {
      // „połówki” na stroju: lewa strona w drugim kolorze, więc motocykl tak samo
      const swap = suit.pattern === 'halves' && side < 0;
      paintSide(ctx, side, swap ? suit.accent : suit.main, swap ? suit.main : suit.accent, suit);
    }
    FENDERS.forEach((f, i) => paintFender(ctx, f, suit, i === 0));
    paintDisc(ctx, suit);
    paintSilencer(ctx);
  });
  c.anisotropy = 8;
  return c;
}

function paintSide(ctx: CanvasRenderingContext2D, side: 1 | -1, main: string, accent: string, suit: Suit) {
  const { top, h } = side > 0 ? RIGHT : LEFT;
  const ink = inkOn(main);
  // głęboki kolor dołu osłon: przyciemniony główny, a przy jasnym głównym prawie czarny
  const deep = lightness(main) > 0.35 ? '#15161a' : shade(main, 0.3);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, SHEET.w, h);
  ctx.clip();
  // odtąd rysujemy w metrach: s w prawo na obrazku, y w górę
  ctx.translate((side > 0 ? -VIEW.x0 : VIEW.x1) * SCALE, top + VIEW.y1 * SCALE);
  ctx.scale(SCALE, -SCALE);
  const path = (points: P[]) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(side * x, y) : ctx.moveTo(side * x, y)));
    ctx.closePath();
  };
  const area = (color: string, points: P[]) => {
    ctx.fillStyle = color;
    path(points);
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
  const inside = (outline: P[], draw: () => void) => {
    ctx.save();
    path(outline);
    ctx.clip();
    draw();
    // jasna wypustka przy krawędzi i ciemny brzeg blachy
    path(outline);
    ctx.lineWidth = 0.026;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.lineWidth = 0.013;
    ctx.strokeStyle = '#0c0c0e';
    ctx.stroke();
    ctx.restore();
  };
  /** ukośny pas przez osłonę: x na dole i na górze, szerokość */
  const slash = (color: string, low: number, high: number, wide: number, y0 = 0.38, y1 = 0.94) =>
    area(color, [[low, y0], [low + wide, y0], [high + wide, y1], [high, y1]]);

  area(main, [[-2, -1], [2, -1], [2, 2], [-2, 2]]);
  // odłamki w odcieniach głównego koloru: oklejenie nie jest jedną płaską plamą
  for (let k = 0; k < 13; k++) {
    const x = -0.95 + k * 0.115;
    const lift = [0.3, 0.12, 0.42, 0.2][k % 4]!;
    ctx.globalAlpha = 0.5;
    area(k % 3 ? shade(main, 0.62) : tint(main, lift), [[x, 0.38], [x + 0.05 + lift * 0.1, 0.38], [x + 0.2 + lift * 0.12, 0.94], [x + 0.17, 0.94]]);
    ctx.globalAlpha = 1;
  }
  /** przednia część przy zbiorniku, taka sama z obu stron */
  const front = () => {
    if (suit.pattern === 'stripes') for (let k = 0; k < 2; k++) slash(k % 2 ? deep : accent, 0.205 + k * 0.042, 0.415 + k * 0.042, 0.024);
    else if (suit.pattern === 'chevron') area(accent, [[0.33, 0.7], [0.355, 0.7], [0.41, 0.8], [0.4, 0.92], [0.375, 0.92], [0.385, 0.8]]);
    else area(accent, [[0.34, 0.66], [0.5, 0.75], [0.5, 0.95], [0.41, 0.95]]);
    label(sponsor(suit, 3), 0.235, 0.752, 0.046, 0.2, ink, 0.24);
  };
  const low = inkOn(deep);
  if (side > 0) {
    inside(BOARD, () => {
      // za nogą zawodnika plansza przechodzi ukosem w ciemny przód
      area(deep, [[-0.13, 0.3], [-0.02, 0.6], [0.2, 0.655], [0.5, 0.76], [0.5, 0.3]]);
      area(accent, [[-0.13, 0.3], [-0.02, 0.6], [0.2, 0.655], [0.5, 0.76], [0.5, 0.735], [0.21, 0.632], [0, 0.578], [-0.095, 0.3]]);
      front();
      if (suit.pattern === 'chevron') for (const k of [0, 0.045]) area(accent, [[-0.13 + k, 0.4], [-0.105 + k, 0.4], [-0.05 + k, 0.58], [-0.1 + k, 0.76], [-0.125 + k, 0.76], [-0.075 + k, 0.58]]);
      bigLogo(ctx, sponsor(suit), -0.385, 0.503, 0.4, 0.23, ink);
      decal(ctx, 1 + (suit.number % 3), -0.53, 0.703, 0.03, ink, accent, 0.17, -0.09);
      decal(ctx, 0, -0.3, 0.676, 0.03, ink, accent, 0.17, -0.12);
      decal(ctx, 2, 0.225, 0.592, 0.032, low, accent, 0.17, 0.12);
    });
  } else {
    inside(PANEL, () => {
      area(accent, [[-0.9, 0.6], [-0.62, 0.6], [-0.56, 0.8], [-0.9, 0.8]]);
      slash(deep, -0.61, -0.5, 0.02);
      label(sponsor(suit, 1), -0.35, 0.659, 0.062, 0.32, ink, -0.1);
    });
    inside(TANK, () => {
      area(deep, [[-0.1, 0.665], [0.2, 0.655], [0.5, 0.76], [0.5, 0.4], [-0.1, 0.4]]);
      area(accent, [[-0.1, 0.665], [0.2, 0.655], [0.5, 0.76], [0.5, 0.735], [0.21, 0.632], [-0.1, 0.645]]);
      front();
    });
  }
  // śruby osłon, przetarcia od butów i kolan
  for (const [x, y] of BOLTS[side]) {
    for (const [r, color] of [[0.0085, '#0b0b0c'], [0.0062, '#8f9296'], [0.0026, '#2a2b2e']] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(side * x, y, r, 0, 7);
      ctx.fill();
    }
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    const x = Math.random() < 0.7 ? -0.05 - Math.random() ** 2 * 0.4 : -0.05 + Math.random() * 0.2;
    const y = 0.42 + Math.random() * 0.3;
    const a = -0.5 + Math.random() * 0.7;
    const long = 0.01 + Math.random() * 0.045;
    ctx.strokeStyle = `rgba(${Math.random() < 0.6 ? '205,200,190' : '10,10,12'}, ${0.08 + Math.random() * 0.2})`;
    ctx.lineWidth = 0.0008 + Math.random() * 0.0016;
    ctx.beginPath();
    ctx.moveTo(side * x, y);
    ctx.lineTo(side * (x + Math.cos(a) * long), y + Math.sin(a) * long);
    ctx.stroke();
  }
  ctx.restore();
}

/** Logo głównego sponsora na planszy: jedno lub dwa słowa jedno pod drugim, tak duże, jak pozwala pole (metry). */
function bigLogo(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, wide: number, high: number, ink: string) {
  const words = name.split(' ');
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 / SCALE, -1 / SCALE);
  ctx.font = 'italic 900 100px system-ui, sans-serif';
  const widest = Math.max(...words.map((w) => ctx.measureText(w).width)) / 100;
  const px = Math.min((wide * SCALE) / widest, (high * SCALE) / words.length / 0.84);
  words.forEach((w, i) => text(ctx, w, 0, (i - (words.length - 1) / 2) * px * 0.84, px, wide * SCALE, ink));
  ctx.restore();
}

const DECALS: [string, Mark][] = [['DEFLEKTOR', 'wedge'], ['KOLEINA', 'bars'], ['METANOL+', 'disc'], ['SZPRYCA', 'ring']];

/** Mała naklejka: znak i nazwa zmyślonej firmy, w metrach, ze środkiem w (x, y). */
function decal(ctx: CanvasRenderingContext2D, n: number, x: number, y: number, size: number, ink: string, accent: string, max: number, tilt: number) {
  const [name, mark] = pick(DECALS, n);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(1 / SCALE, -1 / SCALE);
  const px = size * SCALE;
  ctx.font = `700 ${px}px system-ui, sans-serif`;
  const width = Math.min(ctx.measureText(name).width, max * SCALE - px);
  drawMark(ctx, mark, -width / 2 - px * 0.1, 0, px * 0.38, lightness(accent) < 0.05 ? ink : accent);
  ctx.fillStyle = ink;
  ctx.fillText(name, px * 0.5, 0, width);
  ctx.restore();
}

/** Błotnik: pole w barwach między ciemnymi bokami; na tylnym numer czytany od tyłu. */
function paintFender(ctx: CanvasRenderingContext2D, f: (typeof FENDERS)[number], suit: Suit, rear: boolean) {
  const long = arcLength(f);
  const wide = f.wide * SCALE;
  const deep = '#131417';
  const across = (color: string, a: number, b: number, from = -0.02, to = 1.02) => {
    ctx.fillStyle = color;
    ctx.fillRect(f.left + from * long, FENDER_TOP + a * wide, (to - from) * long, (b - a) * wide);
  };
  across(deep, -0.02, 1.02);
  across(suit.main, 0.2, 0.8);
  for (const a of [0.2, 0.765]) across(suit.accent, a, a + 0.035);
  if (!rear) return;
  across(deep, 0.2, 0.8, 0.36, 0.44); // taśma w poprzek
  across(suit.accent, 0.2, 0.8, 0.02, 0.05);
  ctx.save();
  ctx.translate(f.left + long * 0.2, FENDER_TOP + wide / 2);
  ctx.rotate(Math.PI / 2);
  text(ctx, String(suit.number), 0, 0, wide * 0.6, wide * 0.52, inkOn(suit.main));
  ctx.restore();
}

/** Pełna tarcza po prawej stronie tylnego koła: napis dwa razy, żeby było widać, że się kręci. */
function paintDisc(ctx: CanvasRenderingContext2D, suit: Suit) {
  const { x, y, half } = DISC;
  const circle = (color: string, r: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r * half, 0, 7);
    ctx.fill();
  };
  ctx.fillStyle = '#131417';
  ctx.fillRect(x - half - 4, y - half - 4, half * 2 + 8, half * 2 + 8);
  circle(suit.accent, 0.97);
  circle(suit.main, 0.925);
  for (const turn of [0, Math.PI]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    text(ctx, sponsor(suit, 1), 0, -half * 0.58, half * 0.25, half * 1.05, inkOn(suit.main));
    ctx.restore();
  }
  circle('#131417', 0.24);
}

/** Tłumik: szczotkowana stal, przy rurze przypalona, z naklejką producenta. */
function paintSilencer(ctx: CanvasRenderingContext2D) {
  const w = CAN_LONG * SCALE;
  const h = CAN.r * 2 * SCALE;
  const { left, top } = CAN;
  const steel = ctx.createLinearGradient(left, 0, left + w, 0);
  for (const [at, color] of [[0, '#8b8a87'], [0.7, '#93918d'], [0.88, '#8d7f69'], [0.96, '#6d6277'], [1, '#5d6076']] as const) steel.addColorStop(at, color);
  ctx.fillStyle = steel;
  ctx.fillRect(left - 6, top - 6, w + 12, h + 12);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'}, 0.05)`;
    ctx.fillRect(left, top + Math.random() * h, w, 1);
  }
  ctx.fillStyle = '#131417';
  ctx.fillRect(left + w * 0.2, top + h * 0.2, w * 0.46, h * 0.52);
  drawMark(ctx, 'wedge', left + w * 0.255, top + h * 0.46, h * 0.15, '#c0392f');
  ctx.font = `900 ${h * 0.34}px system-ui, sans-serif`;
  ctx.fillStyle = '#e9e7e1';
  ctx.fillText('DEFLEKTOR', left + w * 0.46, top + h * 0.475, w * 0.33);
  ctx.fillStyle = '#0f0f11';
  for (const at of [0.03, 0.8]) ctx.fillRect(left + w * at, top - 6, w * 0.018, h + 12); // opaski
}
