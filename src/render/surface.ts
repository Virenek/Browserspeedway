import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius, pointOnTrack, trackLength, widthAt } from '../sim/track';

// wygląd, nie symulacja: tu wolno używać Math.random

/**
 * Kolory nawierzchni zmierzone z nagrań z zawodów i przeliczone przez światło gry: suchy,
 * wyślizgany wierzch i wilgotny, sypki materiał spod spodu. Z nich biorą się też pył, szpryca i brud.
 */
const DRY = 0xd3ba9a;
const MOIST = 0x9e7a5c;
/** Nawierzchnia o wilgotności `moisture` (0 sucha, 1 mokra), rozjaśniona `light` razy. */
export function shale(moisture: number, light = 1): THREE.Color {
  return new THREE.Color(DRY).lerp(new THREE.Color(MOIST), moisture).multiplyScalar(light);
}

/** Płynny szum na siatce `cu` × `cv` w kwadracie 0..1, zapętlony na krawędziach. */
export function gridNoise(cu: number, cv: number) {
  const grid = Float32Array.from({ length: cu * cv }, () => Math.random() - 0.5);
  const at = (x: number, y: number) => grid[(y % cv) * cu + (x % cu)]!;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    const x = u * cu;
    const y = v * cv;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = smooth(x - x0);
    const ty = smooth(y - y0);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return top + (bottom - top) * ty;
  };
}

function tileNoise(size: number, cells: number) {
  const noise = gridNoise(cells, cells);
  return (px: number, py: number) => noise(px / size, py / size);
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
  const t = canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const { data } = img;
    for (let y = 0; y < size; y++) {
      const row = y * size;
      const above = ((y + size - 1) % size) * size;
      const below = ((y + 1) % size) * size;
      for (let x = 0; x < size; x++) {
        // wiersz 0 płótna to góra tekstury, stąd odwrócony znak w pionie
        const nx = (height[row + ((x + size - 1) % size)]! - height[row + ((x + 1) % size)]!) * strength;
        const ny = (height[below + x]! - height[above + x]!) * strength;
        const scale = 127.5 / Math.sqrt(nx * nx + ny * ny + 1);
        const i = (row + x) * 4;
        data[i] = nx * scale + 127.5;
        data[i + 1] = ny * scale + 127.5;
        data[i + 2] = scale + 127.5;
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

const smoothstep = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

const TILE = 5; // m: bok kafla z ziarnem

/**
 * Ziarno z bliska: R to drobny piach i kamyki, G grudki sypkiego materiału; 0,5 nic nie zmienia.
 * Nie ma tu żadnych większych plam, bo to one zdradzałyby powtarzanie kafla.
 */
function gritTextures(size: number) {
  const height = new Float32Array(size * size);
  const fine = new Float32Array(size * size);
  const lumps = new Float32Array(size * size);
  const metre = size / TILE;
  const sand = tileNoise(size, 250);
  const clumps = tileNoise(size, 110);
  const soft = tileNoise(size, 42);
  const wobble = tileNoise(size, 9);
  const breaks = tileNoise(size, 26);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // rysy po bronie, poprzerywane i lekko faliste
      const broken = breaks(x, y);
      const rake = broken > 0 ? Math.sin(((y + wobble(x, y) * 0.1 * metre) / size) * Math.PI * 2 * 62) * broken : 0;
      const a = sand(x, y);
      const b = clumps(x, y);
      const c = soft(x, y);
      fine[i] = (Math.random() - 0.5) * 0.17 + a * 0.16 + rake * 0.05;
      lumps[i] = b * 0.3 + c * 0.16;
      height[i] = a * 0.8 + b * 1.1 + c * 0.8 + rake * 0.5;
    }
  }
  /** kamyk albo grudka o nierównym brzegu, oświetlona z jednej strony */
  const stone = (r: number, into: Float32Array, tone: number) => {
    const cx = Math.random() * size;
    const cy = Math.random() * size;
    const squash = 0.6 + Math.random() * 0.4;
    const turn = Math.random() * Math.PI;
    const reach = Math.ceil(r);
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const u = (dx * cos + dy * sin) / r;
        const v = (dy * cos - dx * sin) / squash / r;
        const far = u * u + v * v;
        if (far >= 1) continue;
        const i = ((Math.floor(cy + dy) + size) % size) * size + ((Math.floor(cx + dx) + size) % size);
        const dome = 1 - far;
        into[i] = into[i]! + dome * (tone - (dy / r) * 0.1);
        height[i] = height[i]! + dome * (0.3 + r * 0.12);
      }
    }
  };
  const area = TILE * TILE;
  for (let n = area * 260; n > 0; n--) stone((0.003 + Math.random() * 0.005) * metre + 0.6, fine, (Math.random() - 0.42) * 0.42);
  for (let n = area * 42; n > 0; n--) stone((0.008 + Math.random() ** 3 * 0.02) * metre + 0.5, lumps, (Math.random() - 0.35) * 0.4);

  const map = canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const { data } = img;
    for (let i = 0; i < size * size; i++) {
      data[i * 4] = (fine[i]! + 0.5) * 255;
      data[i * 4 + 1] = (lumps[i]! + 0.5) * 255;
      data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
  map.colorSpace = THREE.NoColorSpace;
  return { map, height };
}

/**
 * Mapa zużycia całego okrążenia, więc nic się na niej nie powtarza. u biegnie wzdłuż toru od
 * linii startu, v od krawężnika do bandy. R: jasność (0,5 zwykła), G: wilgotność, B: sypkość.
 */
function wearTexture(cfg: Config, w: number, h: number) {
  const length = trackLength(cfg);
  const { straightLength: L, radius } = cfg.track;
  const bend = Math.PI * radius;
  const metres = (s: number) => (s * length + L / 2) % length; // od początku prostej startowej
  /** 0 na prostej, 1 w środku łuku */
  const bendness = (s: number) => {
    const m = metres(s) % (L + bend);
    return m < L ? 0 : Math.sin(((m - L) / bend) * Math.PI);
  };
  const widthOf = (s: number) => {
    const p = pointOnTrack(cfg, s, 0);
    return widthAt(cfg, p.x, Math.cos(p.heading - Math.PI / 2));
  };
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // podkład w niskiej rozdzielczości: łaty, wilgoć, odsyp; powiększenie wygładza go za darmo
  const bw = w / 8;
  const bh = h / 2;
  const base = document.createElement('canvas');
  base.width = bw + 2; // po kolumnie zapasu, żeby nie było szwu na linii startu
  base.height = bh;
  const small = base.getContext('2d')!;
  const img = small.createImageData(bw + 2, bh);
  const wide = gridNoise(13, 3);
  const patches = gridNoise(44, 6);
  const blots = gridNoise(150, 15);
  const bands = gridNoise(30, 46);
  for (let x = 0; x < bw + 2; x++) {
    const s = ((x - 0.5) / bw + 1) % 1;
    const curve = bendness(s);
    const width = widthOf(s);
    for (let y = 0; y < bh; y++) {
      const v = (y + 0.5) / bh;
      const off = v * width;
      const big = wide(s, v);
      const patch = patches(s, v);
      const blot = blots(s, v);
      const band = bands(s, v);
      // przy krawężniku koła zdzierają sypki wierzch do twardej, jasnej skorupy
      const line = 3 + big * 3;
      const inside = Math.exp(-(((off - line) / 2.4) ** 2)) * (0.3 + 0.7 * curve);
      const crust = inside * smoothstep(patch + blot * 0.8 + band * 0.6, -0.16, 0.14);
      const drift = smoothstep(blot + patch * 0.8, 0.02, 0.32) * (0.4 + 0.6 * curve) * (1 - crust);
      // zgarnięty pod bandę materiał ma nierówny brzeg
      const heap = smoothstep(off, width - 2.6 + patch * 2.4 + blot * 1.2, width - 0.5);
      const value = 0.49 + big * 0.08 + patch * 0.1 + blot * 0.07 + band * 0.17 + crust * 0.15 - drift * 0.12 - heap * 0.07 - 0.13 * smoothstep(off, width - 0.4, width);
      const moist = 0.62 + big * 0.4 + patch * 0.3 + band * 0.3 - crust * 0.6 + drift * 0.36 + heap * 0.3;
      const loose = 0.42 + band * 0.2 - crust * 0.36 + drift * 0.42 + heap * 0.58;
      img.data.set([value * 255, moist * 255, loose * 255, 255], (y * (bw + 2) + x) * 4);
    }
  }
  small.putImageData(img, 0, 0);
  ctx.drawImage(base, 1, 0, bw, bh, 0, 0, w, h);

  // smugi po kołach: tor jazdy szeroko w łuk, ciasno w środku i szeroko na wyjściu
  const trail = () => {
    const at = (from: number, to: number) => from + Math.random() * (to - from);
    // kolejne punkty co ćwierć okrążenia łuk–prosta: środek prostej, wejście, środek łuku, wyjście
    const knots = [0, 1].flatMap(() => [at(0.2, 0.85), at(0.45, 0.92), at(0.06, 0.62), at(0.35, 0.95)]);
    const stops = [0, L / 2, L / 2 + bend * 0.48, L / 2 + bend].map((m) => m / length);
    const marks = [...stops, ...stops.map((m) => m + 0.5), 1];
    return (s: number) => {
      const p = ((s % 1) + 1) % 1;
      let k = 0;
      while (p >= marks[k + 1]!) k++;
      const t = (p - marks[k]!) / (marks[k + 1]! - marks[k]!);
      return lerp(knots[k % 8]!, knots[(k + 1) % 8]!, t * t * (3 - 2 * t));
    };
  };
  const py = h / cfg.track.bendWidth;
  ctx.lineCap = 'round';
  /** Odcinek smugi; `side` przesuwa go w poprzek o ułamek szerokości. */
  const stroke = (path: (s: number) => number, from: number, metres: number, side: number, wide: number, color: string, alpha: number, op: GlobalCompositeOperation) => {
    ctx.globalCompositeOperation = op;
    ctx.lineWidth = wide * py;
    ctx.strokeStyle = color;
    const pieces = 7;
    const steps = Math.max(2, Math.ceil(metres / pieces / 1.5));
    for (let k = 0; k < pieces; k++) {
      ctx.globalAlpha = alpha * Math.sin(((k + 0.5) / pieces) * Math.PI) * (0.55 + Math.random() * 0.45);
      const start = from + (k / pieces) * (metres / length);
      const wrap = Math.floor(start);
      for (const shift of start - wrap + metres / pieces / length > 1 ? [0, 1] : [0]) {
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const s = start + (i / steps) * (metres / pieces / length);
          ctx.lineTo((s - wrap - shift) * w, (path(s) + side) * h);
        }
        ctx.stroke();
      }
    }
  };
  const DARK = 'rgb(70,255,255)'; // przez mnożenie: ciemniej w R, wilgotniej i sypko bez zmian
  const LIGHT = 'rgb(60,0,0)';
  // szerokie, blade pasy po uślizgu
  for (let n = 70; n > 0; n--) stroke(trail(), Math.random(), 14 + Math.random() * 40, 0, 0.35 + Math.random() * 0.8, 'rgb(255,90,90)', 0.42, 'multiply');
  // wąskie ślady: ciemne dno i jaśniejszy odsyp obok
  for (let n = 300; n > 0; n--) {
    const path = trail();
    const from = Math.random();
    const far = 12 + Math.random() * 60;
    const wide = Math.max(1 / py, 0.08 + Math.random() * 0.14);
    const strong = 0.25 + Math.random() * 0.75;
    stroke(path, from, far, 0, wide, DARK, 0.42 * strong, 'multiply');
    stroke(path, from, far, (wide * 1.1 * (Math.random() < 0.7 ? 1 : -1)) / cfg.track.bendWidth, wide, LIGHT, 0.5 * strong, 'lighter');
  }
  // pod taśmą koła wybierają dołki i wyrzucają materiał za siebie
  const lane = cfg.track.straightWidth / 4;
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 9; k++) {
      const off = ((i + 0.5 + (Math.random() - 0.5) * 0.4) * lane) / cfg.track.straightWidth;
      const drift = (Math.random() - 0.5) * 0.02;
      const from = -(2.2 + Math.random() * 1.2) / length;
      stroke((s) => off + drift * (s - from) * length * 0.2, from, 3 + Math.random() * 7, 0, 0.12 + Math.random() * 0.16, 'rgb(120,255,255)', 0.3, 'multiply');
    }
  }
  ctx.globalAlpha = 1;

  const t = new THREE.CanvasTexture(c);
  t.flipY = false; // krawężnik jest u góry płótna, a w siatce to 0
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Nawierzchnia od krawężnika do bandy. Mapa zużycia mówi, jaki tor jest w danym miejscu, a kafel
 * dokłada ziarno: na wyślizganej skorupie prawie gładkie, w sypkim materiale grube.
 */
export function buildSurface(cfg: Config, detailed: boolean): THREE.Mesh {
  const along = 320;
  const pos: number[] = [];
  const uv: number[] = [];
  const wear: number[] = [];
  const idx: number[] = [];
  // Kafel mierzy w połowie szerokości: na łuku zewnętrzna jest dłuższa niż krawężnik.
  const halfway = (s: number) => {
    const p = pointOnTrack(cfg, s, 0);
    const width = widthAt(cfg, p.x, Math.cos(p.heading - Math.PI / 2));
    return Math.abs(p.x) > cfg.track.straightLength / 2 ? (innerRadius(cfg) + width / 2) / cfg.track.radius : 1;
  };
  const steps = [0];
  for (let i = 0; i < along; i++) steps.push(steps[i]! + halfway((i + 0.5) / along));
  const repeats = Math.round((steps[along]! * trackLength(cfg)) / along / TILE); // całkowita, żeby nie było szwu
  const ridge = gridNoise(90, 1);
  let row = 0;
  for (let i = 0; i <= along; i++) {
    const s = i / along;
    const inner = pointOnTrack(cfg, s, 0);
    const outer = pointOnTrack(cfg, s, 'outer');
    const width = Math.hypot(outer.x - inner.x, outer.y - inner.y);
    // pod samą bandą, gdzie koła już nie sięgają, materiał leży wałem
    const heap = 0.17 + ridge(s, 0) * 0.16;
    // zaczyna się pod krawężnikiem, żeby w spoinie nie prześwitywała trawa
    const offs = [-0.02, 0.14, 0.28, 0.42, 0.56, 0.7, 0.84].map((f) => f * (width - 0.5)).concat(width - 0.5, width - 0.22, width);
    row = offs.length;
    offs.forEach((off, j) => {
      const f = off / width;
      pos.push(inner.x + (outer.x - inner.x) * f, j < row - 2 ? 0 : j < row - 1 ? heap * 0.55 : heap, -(inner.y + (outer.y - inner.y) * f));
      uv.push((steps[i]! / steps[along]!) * repeats, off / TILE);
      wear.push(s, f);
    });
  }
  for (let i = 0; i < along; i++) {
    for (let j = 0; j < row - 1; j++) {
      const k = i * row + j;
      idx.push(k, k + 1, k + row, k + 1, k + row + 1, k + row);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('wear', new THREE.Float32BufferAttribute(wear, 2));
  g.setIndex(idx);
  g.computeVertexNormals();

  const size = detailed ? 1024 : 512;
  const { map, height } = gritTextures(size);
  const wearMap = wearTexture(cfg, size * 4, size / 4);
  const material = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  if (detailed) material.normalMap = normalMap(height, size, 1);
  material.addEventListener('dispose', () => wearMap.dispose());
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { wearMap: { value: wearMap }, dry: { value: shale(0) }, moist: { value: shale(1) } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 wear;\nvarying vec2 vWear;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWear = wear;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D wearMap;\nuniform vec3 dry, moist;\nvarying vec2 vWear;')
      .replace(
        '#include <map_fragment>',
        `vec3 state = texture2D( wearMap, vWear ).rgb;
        vec2 grit = texture2D( map, vMapUv ).rg - 0.5;
        diffuseColor.rgb = mix( dry, moist, state.g ) * ( 0.4 + 1.2 * state.r )
          * ( 1.0 + grit.x * ( 0.7 + 0.9 * state.b ) + grit.y * 1.5 * state.b );`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * ( 0.2 + 1.3 * state.b );'),
      );
  };
  return new THREE.Mesh(g, material);
}

/** Trawa: kępki i źdźbła. `metres` – rozmiar kafla. */
export function grassTexture(metres: number) {
  const size = 512;
  const t = canvasTexture(size, (ctx) => {
    const img = ctx.createImageData(size, size);
    const patches = tileNoise(size, 5);
    const dry = tileNoise(size, 11);
    const tufts = tileNoise(size, 96);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = patches(x, y) * 14 + tufts(x, y) * 26 + (Math.random() - 0.5) * 26;
        // przesuszone plamy żółkną
        const yellow = Math.max(0, dry(x, y)) * 30;
        img.data.set([108 + n * 0.85 + yellow, 138 + n + yellow * 0.35, 66 + n * 0.45, 255], (y * size + x) * 4);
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

/**
 * Trawa z dużymi nierównościami liczonymi z położenia, więc nie widać powtarzania kafla: jaśniejsze
 * i ciemniejsze place, przesuszone łaty, a na murawie pasy po koszeniu i wydeptany brzeg.
 */
export function grassMaterial(map: THREE.Texture, mown: boolean) {
  const material = new THREE.MeshLambertMaterial({ map });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vField;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvField = (modelMatrix * vec4(position, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vField;
        float fieldHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float fieldNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(fieldHash(i), fieldHash(i + vec2(1.0, 0.0)), f.x), mix(fieldHash(i + vec2(0.0, 1.0)), fieldHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float broad = fieldNoise(vField * 0.055), local = fieldNoise(vField * 0.31 + 7.0), fine = fieldNoise(vField * 1.7);
        diffuseColor.rgb *= 0.84 + 0.2 * broad + 0.12 * local;
        // przesuszone, rzadsze miejsca żółkną
        float dryness = smoothstep(0.5, 0.8, broad * 0.5 + local * 0.36 + fine * 0.2);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.45, 0.5, 0.05))) * vec3(1.32, 1.12, 0.62), dryness * 0.62);
        ${
          mown
            ? `// pasy po kosiarce: źdźbła położone raz w jedną, raz w drugą stronę
        float lane = sin(vField.x * 0.62 + (local - 0.5) * 0.35);
        diffuseColor.rgb *= 1.0 + 0.085 * clamp(lane * 4.0, -1.0, 1.0);`
            : ''
        }`,
      );
  };
  material.customProgramCacheKey = () => (mown ? 'murawa' : 'trawa');
  return material;
}
