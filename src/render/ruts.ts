import * as THREE from 'three';

/*
 * Koleiny: świeżo przeorany pas za tylnym kołem, z odsypem po bokach.
 * Ślad przyciemnia i rozjaśnia to, co leży pod nim, więc zawsze ma kolor i ziarno nawierzchni,
 * także w cieniu. Jedna siatka w pętli: po całym biegu to nadal jedno wywołanie rysowania.
 */

// Każdy motocykl ma własny zapas, dłuższy niż okrążenie (odcinek ≥ STEP, czyli co najmniej 480 m):
// stary ślad znika dopiero za plecami, a nie przed kołem na następnym kółku.
const BIKES = 4;
const PER_BIKE = 960;
const SEGMENTS = BIKES * PER_BIKE;
const STEP = 0.5; // m między kolejnymi odcinkami
const STRIDE = 8; // x, y, z, w bok x i z, droga, motocykl, siła
const QUAD = STRIDE * 4;
const TILE = 2.5; // m wzoru wzdłuż śladu

/** Przekrój śladu z grudkami: 128 nic nie zmienia, ciemniej to dno, jaśniej odsyp. */
function profileTexture() {
  const w = 256;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  // brzeg bruzdy faluje; sumy sinusów o całkowitej liczbie okresów zapętlają się bez szwu
  const phase = Array.from({ length: 6 }, () => Math.random() * Math.PI * 2);
  const lumps = Float32Array.from({ length: (w * h) / 16 }, () => Math.random() - 0.5);
  const wave = (x: number, k: number) => Math.sin((x / w) * Math.PI * 2 * k + phase[k % 6]!);
  for (let x = 0; x < w; x++) {
    const left = 0.27 + wave(x, 3) * 0.02 + wave(x, 11) * 0.02 + Math.random() * 0.03;
    const right = 0.27 + wave(x, 4) * 0.02 + wave(x, 13) * 0.02 + Math.random() * 0.03;
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      const side = v < 0.5 ? v / left : (1 - v) / right; // 0 na zewnątrz, 1 na brzegu bruzdy
      const bank = side < 1 ? Math.sin(Math.min(1, side) * Math.PI) ** 1.5 : 0;
      const bottom = THREE.MathUtils.smoothstep(side, 0.85, 1.25);
      const crumbs = lumps[(x >> 2) + (y >> 2) * (w >> 2)]! * (bank * 0.28 + bottom * 0.14) + (Math.random() - 0.5) * (bank * 0.24 + bottom * 0.12);
      const value = 128 * (1 + bank * 0.12 - bottom * (0.3 + 0.05 * wave(x, 7)) + crumbs);
      img.data.set([value, value, value, 255], (y * w + x) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const vertexShader = /* glsl */ `
  attribute vec2 side;
  attribute vec3 trail; // droga od początku, numer motocykla, siła
  uniform vec4 heads;
  varying vec2 vSpot;
  varying float vBehind, vPower;
  void main() {
    vBehind = heads[int(trail.y)] - trail.x;
    // pod kołem ślad ma szerokość opony i dopiero za nim się rozchodzi
    float edge = gl_VertexID % 2 == 0 ? 1.0 : -1.0;
    vec3 p = position + vec3(side.x, 0.0, side.y) * edge * mix(0.4, 1.0, smoothstep(0.0, 1.8, vBehind));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vSpot = vec2(trail.x / ${TILE.toFixed(1)}, edge * 0.5 + 0.5);
    // w oddali tonie w mgle razem z torem; z czasem rozjeżdżają go następni
    vPower = trail.z * clamp(1.0 + mv.z / 420.0, 0.0, 1.0) * mix(1.0, 0.45, smoothstep(15.0, 160.0, vBehind));
  }`;

const fragmentShader = /* glsl */ `
  uniform sampler2D map;
  varying vec2 vSpot;
  varying float vBehind, vPower;
  void main() {
    float power = vPower * smoothstep(0.0, 0.9, vBehind) * (1.0 - smoothstep(430.0, 475.0, vBehind));
    gl_FragColor = vec4(mix(vec3(0.5), texture2D(map, vSpot).rgb, power), 1.0);
  }`;

export function createRuts() {
  const data = new THREE.InterleavedBuffer(new Float32Array(SEGMENTS * QUAD), STRIDE);
  data.setUsage(THREE.DynamicDrawUsage);
  const array = data.array as Float32Array;
  const index: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const k = i * 4;
    index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(data, 3, 0));
  geometry.setAttribute('side', new THREE.InterleavedBufferAttribute(data, 2, 3));
  geometry.setAttribute('trail', new THREE.InterleavedBufferAttribute(data, 3, 5));
  geometry.setIndex(index);
  const heads = new THREE.Vector4();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { map: { value: profileTexture() }, heads: { value: heads } },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      // wynik = 2 · ślad · tor
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -1; // leży na torze: szpryca i pył mają go zasłaniać, nie odwrotnie

  /** gdzie skończył się ostatni pełny odcinek każdego motocykla */
  const ends: ({ x: number; z: number; ax: number; az: number; power: number } | undefined)[] = [];
  const next = Array<number>(BIKES).fill(0);
  const driven = Array<number>(BIKES).fill(0);
  let cleared = false;

  const put = (at: number, x: number, z: number, ax: number, az: number, distance: number, lane: number, power: number) => {
    for (const k of [at, at + STRIDE]) array.set([x, 0.008, z, ax, az, distance, lane, power], k);
  };

  return {
    mesh,
    /** Koło motocykla `i` w (x, z); x = null przerywa ślad. `slip` poszerza go w uślizgu. */
    track(i: number, x: number | null, z: number, slip: number) {
      if (x === null) {
        ends[i] = undefined;
        return;
      }
      const end = ends[i];
      const dx = x - (end?.x ?? x);
      const dz = z - (end?.z ?? z);
      const length = Math.hypot(dx, dz);
      // skok o kilka metrów to nowe ustawienie (start, rollback), nie ślad; nowy zaczyna się od zera
      if (!end || length >= 4) {
        ends[i] = { x, z, ax: 0, az: 0, power: 0 };
        return;
      }
      if (length < 0.02) return;
      const half = 0.15 + Math.min(0.3, Math.abs(slip) * 0.42);
      const ax = (-dz / length) * half;
      const az = (dx / length) * half;
      const power = 0.7 + Math.min(0.3, Math.abs(slip) * 0.6);
      const lane = i % BIKES;
      const start = (lane * PER_BIKE + next[lane]!) * QUAD;
      const head = driven[lane]! + length;
      // ostatni odcinek rośnie z każdą klatką, żeby ślad nie skakał za kołem
      put(start, end.x, end.z, end.ax || ax, end.az || az, driven[lane]!, lane, end.power);
      put(start + STRIDE * 2, x, z, ax, az, head, lane, power);
      heads.setComponent(lane, head);
      data.addUpdateRange(start, QUAD);
      if (length < STEP) return;
      next[lane] = (next[lane]! + 1) % PER_BIKE;
      driven[lane] = head;
      ends[i] = { x, z, ax, az, power };
    },
    flush() {
      // po czyszczeniu na kartę musi iść całość, nie tylko nowe odcinki
      if (cleared) data.clearUpdateRanges();
      if (cleared || data.updateRanges.length) data.needsUpdate = true;
      cleared = false;
    },
    clear() {
      array.fill(0);
      cleared = true;
      ends.length = 0;
      next.fill(0);
      driven.fill(0);
      heads.set(0, 0, 0, 0);
    },
  };
}
