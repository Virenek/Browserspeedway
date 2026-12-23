import * as THREE from 'three';
import type { Config } from '../sim/config';
import { pointOnTrack } from '../sim/track';
import type { Venue } from '../sim/tracks';
import { shale } from './surface';

/*
 * Dmuchana banda z reklamami i to, co stoi tuż za nią. Nazwy firm na reklamach są zmyślone.
 * Wygląd, nie symulacja: tu wolno używać Math.random.
 */

type Mark = 'disc' | 'ring' | 'bars' | 'wedge' | 'none';
interface Ad {
  text: string;
  small?: string;
  paper: string;
  ink: string;
  accent: string;
  mark: Mark;
  font: string;
}

const HEAVY = '900 {}px "Arial Black", system-ui, sans-serif';
const BOLD = '700 {}px "Segoe UI", Roboto, system-ui, sans-serif';
const SLANT = 'italic 800 {}px "Segoe UI", Roboto, system-ui, sans-serif';

const ADS: Ad[] = [
  { text: 'speedwaygame.pl', paper: '#1d1f23', ink: '#e9e7e1', accent: '#c0392f', mark: 'none', font: BOLD },
  { text: 'SJENIT-BUD', small: 'KRUSZYWA · DROGI · TORY', paper: '#e7e5df', ink: '#1d3663', accent: '#1d3663', mark: 'wedge', font: HEAVY },
  { text: 'KOLEINA', small: 'HYDRAULIKA SIŁOWA', paper: '#1d1f23', ink: '#e9e7e1', accent: '#8d9298', mark: 'bars', font: BOLD },
  { text: 'ŁUK OPONY', paper: '#212327', ink: '#d9b23a', accent: '#d9b23a', mark: 'ring', font: SLANT },
  { text: 'METANOL+', small: 'STACJE PALIW', paper: '#e7e5df', ink: '#1a1b1e', accent: '#c0392f', mark: 'disc', font: HEAVY },
  { text: 'TAŚMA TRANS', paper: '#1f3f2d', ink: '#e9e7e1', accent: '#e9e7e1', mark: 'bars', font: SLANT },
  { text: 'speedwaygame.pl', paper: '#e7e5df', ink: '#1a1b1e', accent: '#c0392f', mark: 'none', font: BOLD },
  { text: 'DEFLEKTOR', small: 'TŁUMIKI I WYDECHY', paper: '#1d1f23', ink: '#e9e7e1', accent: '#c0392f', mark: 'wedge', font: HEAVY },
  { text: 'Piekarnia Wiraż', paper: '#e7e5df', ink: '#5a3a22', accent: '#a8762f', mark: 'disc', font: BOLD },
  { text: 'BANDA ENERGIA', paper: '#1c2f55', ink: '#e9e7e1', accent: '#d9b23a', mark: 'ring', font: BOLD },
  { text: 'SZPRYCA', small: 'MYJNIE SAMOCHODOWE', paper: '#1d1f23', ink: '#e9e7e1', accent: '#6f93b8', mark: 'disc', font: SLANT },
  { text: 'CZWARTY ŁUK', small: 'MEBLE NA WYMIAR', paper: '#e7e5df', ink: '#26282c', accent: '#1f5a3a', mark: 'ring', font: BOLD },
  { text: 'SPRZĘGŁO SERWIS', paper: '#7d2622', ink: '#e9e7e1', accent: '#e9e7e1', mark: 'bars', font: BOLD },
  { text: 'KOLEINA', small: 'HYDRAULIKA SIŁOWA', paper: '#1d1f23', ink: '#e9e7e1', accent: '#8d9298', mark: 'bars', font: BOLD },
  { text: 'ŻUŻEL', small: 'TYGODNIK KIBICA', paper: '#e7e5df', ink: '#a32c26', accent: '#a32c26', mark: 'none', font: HEAVY },
  { text: 'PARK MASZYN', small: 'WYPOŻYCZALNIA', paper: '#212327', ink: '#e9e7e1', accent: '#c77a2c', mark: 'wedge', font: SLANT },
];
const COLS = 4;
const ROWS = ADS.length / COLS;

/** Wycinek arkusza z reklamą `n`: lewy dolny róg i rozmiar w uv. */
const cellOf = (n: number) => {
  const k = ((n % ADS.length) + ADS.length) % ADS.length;
  return { u: (k % COLS) / COLS, v: 1 - (Math.floor(k / COLS) + 1) / ROWS, w: 1 / COLS, h: 1 / ROWS };
};

function drawAd(ctx: CanvasRenderingContext2D, ad: Ad, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = ad.paper;
  ctx.fillRect(x, y, w, h);
  const r = h * 0.2;
  const middle = y + h * (ad.small ? 0.42 : 0.5);
  const fit = (text: string, font: string, size: number, room: number) => {
    do ctx.font = font.replace('{}', String(size--));
    while (ctx.measureText(text).width > room);
    return ctx.measureText(text).width;
  };
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const gap = ad.mark === 'none' ? 0 : r * 2.7;
  const width = fit(ad.text, ad.font, Math.round(h * 0.38), w * 0.84 - gap);
  const left = x + (w - width - gap) / 2;
  ctx.fillStyle = ad.ink;
  ctx.fillText(ad.text, left + gap, middle);
  if (ad.small) {
    fit(ad.small, BOLD, Math.round(h * 0.13), w * 0.84 - gap);
    ctx.globalAlpha = 0.8;
    ctx.fillText(ad.small, left + gap, y + h * 0.69);
    ctx.globalAlpha = 1;
  }
  const cx = left + r;
  const cy = y + h * 0.48;
  ctx.fillStyle = ctx.strokeStyle = ad.accent;
  ctx.lineWidth = r * 0.42;
  ctx.beginPath();
  if (ad.mark === 'disc') ctx.arc(cx, cy, r, 0, Math.PI * 2);
  if (ad.mark === 'wedge') {
    ctx.moveTo(cx - r, cy + r * 0.85);
    ctx.lineTo(cx + r * 0.15, cy - r);
    ctx.lineTo(cx + r, cy + r * 0.85);
  }
  ctx.fill();
  if (ad.mark === 'ring') {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.8, 0.5, Math.PI * 1.75);
    ctx.stroke();
  }
  if (ad.mark === 'bars') for (let k = 0; k < 3; k++) ctx.fillRect(cx - r + k * r * 0.7, cy - r + k * r * 0.35, r * 0.42, r * 2 - k * r * 0.35);
}

/** Szlaka, fale plandeki i szwy na jednym segmencie; malowane dwa razy i kładzione na wszystkie reklamy. */
function soiling(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  // plandeka: lekkie fale i wyblakłe miejsca
  for (let i = 0; i < 9; i++) {
    const at = Math.random() * w;
    const half = w * (0.02 + Math.random() * 0.05);
    const fold = ctx.createLinearGradient(at - half, 0, at + half, 0);
    const tone = Math.random() < 0.5 ? '255,255,255' : '0,0,0';
    fold.addColorStop(0, `rgba(${tone},0)`);
    fold.addColorStop(0.5, `rgba(${tone},${0.03 + Math.random() * 0.05})`);
    fold.addColorStop(1, `rgba(${tone},0)`);
    ctx.fillStyle = fold;
    ctx.fillRect(at - half, 0, half * 2, h);
  }
  // drobna szpryca: przy ziemi gęsta, wyżej pojedyncze kropki
  for (let i = 0; i < w * 6; i++) {
    const low = Math.random() ** 2.4;
    const r = (h / 128) * (0.3 + Math.random() ** 3 * 1.3);
    ctx.fillStyle = `rgba(${112 + Math.random() * 40},${88 + Math.random() * 34},${66 + Math.random() * 26},${0.15 + Math.random() * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(Math.random() * w, h * (1 - (1 - low) ** 1.6 * 0.95), r, r * (0.8 + Math.random() * 0.8), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const dust = ctx.createLinearGradient(0, h, 0, h * 0.35);
  dust.addColorStop(0, 'rgba(136,108,82,0.85)');
  dust.addColorStop(0.18, 'rgba(136,108,82,0.5)');
  dust.addColorStop(0.5, 'rgba(136,108,82,0.16)');
  dust.addColorStop(1, 'rgba(136,108,82,0)');
  ctx.fillStyle = dust;
  ctx.fillRect(0, 0, w, h);
  // szew między segmentami
  for (const [edge, dir] of [[0, 1], [w, -1]] as const) {
    const seam = ctx.createLinearGradient(edge, 0, edge + dir * w * 0.022, 0);
    seam.addColorStop(0, 'rgba(0,0,0,0.6)');
    seam.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = seam;
    ctx.fillRect(dir > 0 ? edge : edge - w * 0.022, 0, w * 0.022, h);
  }
  return c;
}

/** Arkusz reklam; `dirty` dokłada szlakę od dołu i szwy (banda), bez tego to czyste tablice. */
function adSheet(cell: number, dirty: boolean) {
  const w = cell;
  const h = Math.round(cell / 3.75);
  const c = document.createElement('canvas');
  c.width = w * COLS;
  c.height = h * ROWS;
  const ctx = c.getContext('2d')!;
  const soil = dirty && [soiling(w, h), soiling(w, h), soiling(w, h)];
  ADS.forEach((ad, n) => {
    const x = (n % COLS) * w;
    const y = Math.floor(n / COLS) * h;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    drawAd(ctx, ad, x, y, w, h);
    if (soil) ctx.drawImage(soil[n % soil.length]!, x, y);
    ctx.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const PANEL = 4.5; // m długości segmentu
const STEPS = 6; // podziały segmentu: wybrzusza się między szwami
/** Przekrój od strony toru: [ile w głąb, wysokość, ile się wybrzusza]. */
const FACE: [number, number, number][] = [[0.03, 0, 0], [0, 0.22, 0.6], [-0.01, 0.55, 1], [0, 0.88, 0.8], [0.05, 1.1, 0.1]];
/** Biały wałek na górze, dalej plecy bandy. */
const ROLL: [number, number][] = [[0.05, 1.1], [0.0, 1.17], [0.03, 1.28], [0.13, 1.35], [0.25, 1.33], [0.32, 1.22]];
const BACK: [number, number][] = [[0.3, 1.22], [0.36, 0.6], [0.32, 0]];

/** Wstęga o dowolnym przekroju: `at(i, k)` daje punkt, `uv` i kolor opcjonalnie. */
function loft(columns: number, rows: number, at: (i: number, k: number) => { p: [number, number, number]; uv?: [number, number]; tint?: THREE.Color }, breaks = columns) {
  const pos: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < columns; i++) {
    for (let k = 0; k < rows; k++) {
      const v = at(i, k);
      pos.push(...v.p);
      uv.push(...(v.uv ?? [0, 0]));
      const { r, g, b } = v.tint ?? { r: 1, g: 1, b: 1 };
      color.push(r, g, b);
      if (i % breaks === breaks - 1 || i === columns - 1 || k === rows - 1) continue;
      const n = i * rows + k;
      index.push(n, n + 1, n + rows, n + 1, n + rows + 1, n + rows);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Zamienia ułamek długości bandy na miejsce na okrążeniu: na łukach banda jest dłuższa niż tor. */
function alongFence(cfg: Config) {
  const fine = 2000;
  const length = [0];
  let last = pointOnTrack(cfg, 0, 'outer');
  for (let i = 1; i <= fine; i++) {
    const p = pointOnTrack(cfg, i / fine, 'outer');
    length.push(length[i - 1]! + Math.hypot(p.x - last.x, p.y - last.y));
    last = p;
  }
  const total = length[fine]!;
  let k = 0;
  return {
    total,
    at(share: number) {
      const want = share * total;
      if (length[k]! > want) k = 0;
      while (k < fine - 1 && length[k + 1]! < want) k++;
      return (k + Math.min(1, (want - length[k]!) / (length[k + 1]! - length[k]!))) / fine;
    },
  };
}

export function buildFence(cfg: Config, detailed: boolean) {
  const group = new THREE.Group();
  const line = alongFence(cfg);
  const panels = Math.round(line.total / PANEL);
  const place = (s: number, out: number, h: number): [number, number, number] => {
    const p = pointOnTrack(cfg, s, 'outer');
    return [p.x + Math.sin(p.heading) * out, h, -(p.y - Math.cos(p.heading) * out)];
  };
  // na łukach koła sypią szlaką w bandę, więc tam jest brudniejsza
  const share = cfg.track.straightLength / (2 * cfg.track.straightLength + 2 * Math.PI * cfg.track.radius);
  const clean = new THREE.Color(1, 1, 1);
  const soiled = shale(0.25, 1.15);
  const dirtAt = (s: number) => {
    const half = ((s % 0.5) + 0.5) % 0.5; // 0 i 0.5 to środki prostych
    const inBend = THREE.MathUtils.smoothstep(Math.min(half, 0.5 - half), share / 2 - 0.02, share / 2 + 0.06);
    return 0.12 + 0.33 * inBend + 0.12 * Math.sin(s * 170) * Math.sin(s * 61);
  };

  const sheet = adSheet(detailed ? 720 : 480, true);
  const cols = panels * (STEPS + 1);
  // od środka toru napisy czytają się w prawo, a s rośnie w lewo, więc u biegnie na odwrót
  const face = loft(cols, FACE.length, (i, k) => {
    const n = Math.floor(i / (STEPS + 1));
    const t = (i % (STEPS + 1)) / STEPS;
    const s = line.at((n + t) / panels);
    const [out, h, bulge] = FACE[k]!;
    const cell = cellOf(-n);
    const swell = bulge * 0.075 * Math.sin(Math.PI * t) ** 0.6;
    const v = h / 1.1;
    return {
      p: place(s, out - swell, h),
      uv: [cell.u + cell.w * (1 - t), cell.v + cell.h * v],
      tint: clean.clone().lerp(soiled, dirtAt(s) * (1.25 - v * 0.8)),
    };
  }, STEPS + 1);
  group.add(new THREE.Mesh(face, new THREE.MeshLambertMaterial({ map: sheet, vertexColors: true })));

  const cream = new THREE.Color(0xd9d6cc);
  const rollCols = panels * STEPS + 1;
  const roll = loft(rollCols, ROLL.length, (i, k) => {
    const s = line.at(i / (rollCols - 1));
    const [out, h] = ROLL[k]!;
    const pinch = i % STEPS === 0 ? 0.03 : 0;
    return { p: place(s, out, h - pinch * (h - 1.1) * 4), tint: cream.clone().lerp(soiled, dirtAt(s) * 0.55).multiplyScalar(i % STEPS === 0 ? 0.72 : 1) };
  });
  const back = loft(Math.ceil(rollCols / 3) + 1, BACK.length, (i, k) => {
    const [out, h] = BACK[k]!;
    return { p: place(line.at(Math.min(1, (i * 3) / (rollCols - 1))), out, h), tint: new THREE.Color(0x5b6066) };
  });
  const plain = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  group.add(new THREE.Mesh(roll, plain), new THREE.Mesh(back, plain));
  return { group, faces: group.children.slice() };
}

/** Odcinki bez trybun: [od, do, ile plansz]. */
const OPEN: Partial<Record<Venue, [number, number, number]>> = { rybnik: [0.63, 0.86, 8], classic: [0.14, 0.2, 2] };

/** Trójkątne tablice reklamowe na murawie, jak na lidze, i duże plansze za bandą tam, gdzie nie ma trybun. */
export function buildBoards(cfg: Config) {
  const pos: number[] = [];
  const uv: number[] = [];
  const LONG = 2.9;
  const TALL = 0.72;
  const FOOT = 0.42;
  const quad = (a: number[], b: number[], c: number[], d: number[], cell: ReturnType<typeof cellOf>) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    const { u, v, w, h } = cell;
    uv.push(u, v, u + w, v, u + w, v + h, u, v, u + w, v + h, u, v + h);
  };
  const dark = [0, 2, 7, 10, 13]; // na murawie stoją prawie same czarne
  const light = [1, 11, 6, 4, 9, 14, 8];
  let n = 0;
  // grupy: [środek na okrążeniu, ile tablic, jak głęboko na murawie]
  for (const [centre, count, off] of [[0.17, 4, -10], [0.25, 4, -11], [0.33, 4, -10], [0.455, 6, -10], [0.545, 6, -10], [0.67, 4, -10], [0.75, 4, -11], [0.83, 4, -10]] as const) {
    const here = pointOnTrack(cfg, centre, off);
    const next = pointOnTrack(cfg, centre + 0.001, off);
    const step = ((LONG + 0.3) * 0.001) / Math.hypot(next.x - here.x, next.y - here.y); // na łuku wewnątrz jest ciaśniej
    for (let i = 0; i < count; i++) {
      const s = centre + (i - (count - 1) / 2) * step;
      const p = pointOnTrack(cfg, s, off);
      const along = { x: Math.cos(p.heading), z: -Math.sin(p.heading) };
      const out = { x: Math.sin(p.heading), z: Math.cos(p.heading) };
      const at = (l: number, o: number, y: number) => [p.x + along.x * l + out.x * o, y, -p.y + along.z * l + out.z * o];
      const cell = cellOf(dark[n++ % dark.length]!);
      const e = LONG / 2;
      // strona do toru i druga do środka; każda czyta się od swojej strony
      quad(at(-e, FOOT, 0), at(e, FOOT, 0), at(e, 0, TALL), at(-e, 0, TALL), cell);
      quad(at(e, -FOOT, 0), at(-e, -FOOT, 0), at(-e, 0, TALL), at(e, 0, TALL), cell);
      const edge = { ...cell, w: 0.002, h: 0.01, v: cell.v + cell.h * 0.9 };
      for (const l of [-e, e]) quad(at(l, -FOOT, 0), at(l, FOOT, 0), at(l, 0, TALL), at(l, 0, TALL), edge);
    }
  }
  const bare = OPEN[cfg.track.venue];
  if (bare) {
    const [from, to, count] = bare;
    for (let i = 0; i < count; i++) {
      const p = pointOnTrack(cfg, from + ((to - from) * (i + 0.5)) / count, 'outer');
      const wide = i % 3 === 1 ? 5.6 : 4.2;
      const high = wide / 1.875;
      const low = 0.9 + (i % 2) * 0.35;
      const at = (l: number, y: number) => [p.x + Math.sin(p.heading) * 5.2 + Math.cos(p.heading) * l, y, -(p.y - Math.cos(p.heading) * 5.2) - Math.sin(p.heading) * l];
      quad(at(wide, low), at(-wide, low), at(-wide, low + high), at(wide, low + high), cellOf(light[i % light.length]!));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: adSheet(384, false), side: THREE.DoubleSide }));
}
