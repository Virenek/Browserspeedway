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

/** Wysokości zamienione na mapę normalnych, żeby słońce łapało grudki i bruzdy. */
function normalMap(height: Float32Array, size: number, strength: number) {
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]!;
  const t = canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const n = new THREE.Vector3();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // wiersz 0 płótna to góra tekstury, stąd odwrócony znak w pionie
        n.set((at(x - 1, y) - at(x + 1, y)) * strength, (at(x, y + 1) - at(x, y - 1)) * strength, 1).normalize();
        img.data.set([(n.x + 1) * 127.5, (n.y + 1) * 127.5, (n.z + 1) * 127.5, 255], (y * size + x) * 4);
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Sjenit: ziarno, grudki i bruzdy po równaniu toru, ciągnące się wzdłuż jazdy (oś u). */
function shaleTextures(size: number) {
  const height = new Float32Array(size * size); // kafel 8 × 8 m
  const scale = size / 512;
  const map = canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const patches = tileNoise(size, 6);
    const clumps = tileNoise(size, 40);
    const fine = tileNoise(size, 128);
    const wave = tileNoise(size, 5);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = y + wave(x, y) * 14 * scale;
        const groove = Math.sin((v / size) * Math.PI * 2 * 26) * 4 + Math.sin((v / size) * Math.PI * 2 * 9) * 3;
        const grain = (Math.random() - 0.5) * 20;
        const n = patches(x, y) * 20 + clumps(x, y) * 24 + fine(x, y) * 22 + groove + grain;
        // ciemniejsze miejsca są chłodniejsze, jasne bardziej rdzawe
        const warm = patches(x, y) * 10;
        img.data.set([134 + n + warm, 89 + n * 0.78, 68 + n * 0.66 - warm * 0.4, 255], (y * size + x) * 4);
        height[y * size + x] = clumps(x, y) * 1.1 + fine(x, y) * 0.9 + groove * 0.09 + grain * 0.012;
      }
    }
    // kamyki: ciemny żwir i jaśniejsze okruchy z cieniem
    for (let i = 0; i < 3400 * scale * scale; i++) {
      const x = Math.floor(Math.random() * size);
      const y = Math.floor(Math.random() * size);
      const r = Math.round((Math.random() < 0.04 ? 3.4 : Math.random() < 0.3 ? 2 : 1) * scale);
      const light = Math.random() < 0.45;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const i = ((y + dy + size) % size) * size + ((x + dx + size) % size);
          const k = light ? (dy <= 0 ? 1.17 : 0.88) : 0.78;
          for (let c = 0; c < 3; c++) img.data[i * 4 + c] = img.data[i * 4 + c]! * k;
          height[i] = height[i]! + 0.55 * (1 - (dx * dx + dy * dy) / (r * r + 1));
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  return { map, normal: normalMap(height, size, 2.2) };
}

const smoothstep = THREE.MathUtils.smoothstep;

/**
 * Nawierzchnia od krawężnika do bandy. Kafel daje ziarno, a kolory wierzchołków to,
 * co widać z daleka: wyjeżdżoną ścieżkę, odsypany materiał pod bandą i plamy wilgoci.
 */
export function buildSurface(cfg: Config, detailed: boolean): THREE.Mesh {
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
  const { map, normal } = shaleTextures(detailed ? 1024 : 512);
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide });
  if (detailed) {
    material.normalMap = normal;
    material.normalScale.set(0.45, 0.45);
  } else normal.dispose();
  // druga, dużo rzadsza próbka tej samej tekstury rozbija widoczne powtarzanie kafla
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      diffuseColor.rgb *= clamp(texture2D(map, vMapUv * 0.137 + 0.31).r * 3.4 + 0.3, 0.72, 1.3);`,
    );
  };
  return new THREE.Mesh(g, material);
}

/** Trawa: kępki i źdźbła; `stripes` daje pasy po koszeniu. `metres` – rozmiar kafla. */
export function grassTexture(metres: number, stripes: boolean) {
  const size = 512;
  const t = canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const patches = tileNoise(size, 5);
    const dry = tileNoise(size, 11);
    const tufts = tileNoise(size, 96);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const stripe = stripes ? (x < size / 2 ? 9 : -6) : 0;
        const n = patches(x, y) * 20 + tufts(x, y) * 30 + (Math.random() - 0.5) * 22 + stripe;
        // przesuszone plamy żółkną
        const yellow = Math.max(0, dry(x, y)) * 44;
        img.data.set([92 + n * 0.8 + yellow, 126 + n + yellow * 0.35, 62 + n * 0.45, 255], (y * size + x) * 4);
      }
    }
    ctx.putImageData(img, 0, 0);
    // pojedyncze źdźbła widoczne z bliska
    ctx.lineWidth = 1;
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.strokeStyle = Math.random() < 0.5 ? 'rgba(170,196,96,0.2)' : 'rgba(30,58,22,0.22)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (Math.random() - 0.5) * 4, y - 3 - Math.random() * 5);
      ctx.stroke();
    }
  });
  t.repeat.set(1 / metres, 1 / metres);
  return t;
}
