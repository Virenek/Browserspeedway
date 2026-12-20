import * as THREE from 'three';
import type { Config } from '../sim/config';
import { pointOnTrack, trackLength } from '../sim/track';

// wygląd, nie symulacja: tu wolno używać Math.random

/** Płynny szum, który zapętla się na krawędziach kafla. */
function tileNoise(size: number, cells: number) {
  const grid = Float32Array.from({ length: cells * cells }, () => Math.random() - 0.5);
  const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)]!;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (px: number, py: number) => {
    const x = (px / size) * cells;
    const y = (py / size) * cells;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = smooth(x - x0);
    const ty = smooth(y - y0);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return top + (bottom - top) * ty;
  };
}

function canvasTexture(size: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Sjenit: ziarno, grudki i bruzdy po równaniu toru, ciągnące się wzdłuż jazdy (oś u). */
function shaleTexture() {
  const size = 512; // kafel 8 × 8 m
  return canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const patches = tileNoise(size, 6);
    const clumps = tileNoise(size, 40);
    const wave = tileNoise(size, 5);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = y + wave(x, y) * 14;
        const groove = Math.sin((v / size) * Math.PI * 2 * 26) * 5 + Math.sin((v / size) * Math.PI * 2 * 9) * 4;
        const n = patches(x, y) * 26 + clumps(x, y) * 30 + groove + (Math.random() - 0.5) * 34;
        img.data.set([146 + n, 80 + n * 0.75, 54 + n * 0.6, 255], (y * size + x) * 4);
      }
    }
    // kamyki: ciemny żwir i jaśniejsze okruchy z cieniem
    for (let i = 0; i < 2600; i++) {
      const x = Math.floor(Math.random() * size);
      const y = Math.floor(Math.random() * size);
      const r = Math.random() < 0.05 ? 3 : Math.random() < 0.3 ? 2 : 1;
      const light = Math.random() < 0.45;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const at = (((y + dy + size) % size) * size + ((x + dx + size) % size)) * 4;
          const k = light ? (dy <= 0 ? 1.28 : 0.82) : 0.62;
          for (let c = 0; c < 3; c++) img.data[at + c] = img.data[at + c]! * k;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

const smoothstep = THREE.MathUtils.smoothstep;

/**
 * Nawierzchnia od krawężnika do bandy. Kafel daje ziarno, a kolory wierzchołków to,
 * co widać z daleka: wyjeżdżoną ścieżkę, odsypany materiał pod bandą i plamy wilgoci.
 */
export function buildSurface(cfg: Config): THREE.Mesh {
  const along = 320;
  const across = 24;
  const length = trackLength(cfg);
  const repeats = Math.round(length / 8); // całkowita liczba, żeby nie było szwu
  const pos: number[] = [];
  const uv: number[] = [];
  const colors: number[] = [];
  const idx: number[] = [];
  const phases = Array.from({ length: 4 }, () => Math.random() * Math.PI * 2);
  for (let i = 0; i <= along; i++) {
    const s = i / along;
    const inner = pointOnTrack(cfg, s, 0);
    const outer = pointOnTrack(cfg, s, 'outer');
    const width = Math.hypot(outer.x - inner.x, outer.y - inner.y);
    const fromStart = (s > 0.5 ? s - 1 : s) * length; // m od linii, ujemne przed nią
    for (let j = 0; j <= across; j++) {
      const f = j / across;
      const off = f * width;
      pos.push(inner.x + (outer.x - inner.x) * f, 0, -(inner.y + (outer.y - inner.y) * f));
      uv.push(s * repeats, off / 8);

      const wave = (k: number, m: number) => Math.sin(s * Math.PI * 2 * k + phases[m]! + off * 0.7 * (m % 2 ? 1 : -1));
      const damp = wave(7, 0) * 0.05 + wave(17, 1) * 0.04 + wave(31, 2) * 0.03;
      const line = 3.2 + wave(5, 3) * 0.8; // ścieżka lekko wężykuje
      const groove = Math.exp(-(((off - line) / 1.8) ** 2)); // ubita, ciemna i gładka
      const second = Math.exp(-(((off - width * 0.55) / 1.6) ** 2)) * 0.4;
      const loose = smoothstep(off, width - 4, width - 0.6); // jasny, suchy odsyp
      // czarne ślady palonej gumy za polami startowymi i przed nimi
      const lane = Math.abs(((off / (cfg.track.straightWidth / 4)) % 1) - 0.5);
      const rubber =
        fromStart > -2.6 && fromStart < 9 && lane < 0.2 ? 0.22 * (1 - smoothstep(fromStart, 0, 9)) : 0;
      const shade = 1 + damp - groove * 0.3 - second * 0.2 - rubber;
      colors.push(shade + loose * 0.28, shade + loose * 0.2, shade + loose * 0.08);
    }
  }
  const row = across + 1;
  for (let i = 0; i < along; i++) {
    for (let j = 0; j < across; j++) {
      const k = i * row + j;
      idx.push(k, k + 1, k + row, k + 1, k + row + 1, k + row);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(
    g,
    new THREE.MeshLambertMaterial({ map: shaleTexture(), vertexColors: true, side: THREE.DoubleSide }),
  );
}

/** Trawa: kafel z kępkami; `stripes` daje pasy po koszeniu. `metres` – rozmiar kafla. */
export function grassTexture(metres: number, stripes: boolean) {
  const size = 256;
  const t = canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const patches = tileNoise(size, 8);
    const tufts = tileNoise(size, 48);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const stripe = stripes ? (x < size / 2 ? 9 : -5) : 0;
        const n = patches(x, y) * 22 + tufts(x, y) * 26 + (Math.random() - 0.5) * 26 + stripe;
        img.data.set([72 + n * 0.8, 116 + n, 50 + n * 0.5, 255], (y * size + x) * 4);
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  t.repeat.set(1 / metres, 1 / metres);
  return t;
}
