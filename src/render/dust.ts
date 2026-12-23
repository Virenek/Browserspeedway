import * as THREE from 'three';
import { shale } from './surface';

/*
 * Szpryca spod tylnego koła: gęsty pióropusz drobnej nawierzchni przy kole, ciężkie grudki
 * lecące łukiem i lekki pył, który chwilę wisi.
 * Czysta ozdoba, więc może używać Math.random.
 */

/** Grudka o poszarpanym brzegu, cieniowana od góry. */
function clodSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const shade = ctx.createLinearGradient(0, 8, 0, 56);
  shade.addColorStop(0, '#fff');
  shade.addColorStop(1, '#777');
  ctx.fillStyle = shade;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 17 + Math.random() * 13;
    ctx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  ctx.fill();
  return new THREE.CanvasTexture(c);
}

/** Garść drobin: z wielu takich powstaje ziarnisty pióropusz. */
function gritSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * 28;
    const light = 150 + Math.floor(Math.random() * 105);
    ctx.fillStyle = `rgb(${light},${light},${light})`;
    ctx.beginPath();
    ctx.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 1.2 + Math.random() * 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

/** Miękki, nierówny kłąb. */
function puffSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * 34;
    const x = 64 + Math.cos(a) * d;
    const y = 64 + Math.sin(a) * d;
    const r = 14 + Math.random() * 16;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.2)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return new THREE.CanvasTexture(c);
}

const vertexShader = /* glsl */ `
  attribute float size, alpha, shade;
  uniform float height;
  varying float vAlpha, vShade;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float depth = max(0.1, -mv.z);
    gl_PointSize = min(height * 0.7, size * projectionMatrix[1][1] * height * 0.5 / depth);
    // tuż przed kamerą pył znika, żeby nie zasłaniał toru
    vAlpha = alpha * smoothstep(0.5, 2.2, depth);
    vShade = shade;
  }`;

const fragmentShader = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 color;
  varying float vAlpha, vShade;
  void main() {
    vec4 t = texture2D(map, gl_PointCoord);
    float a = t.a * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(color * vShade * t.rgb, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

interface Kind {
  color: THREE.Color;
  map: THREE.Texture;
  gravity: number;
  /** ułamek prędkości tracony na sekundę */
  drag: number;
  /** przyrost rozmiaru w m/s */
  grow: number;
  opacity: number;
}

function createPool(count: number, kind: Kind) {
  const geometry = new THREE.BufferGeometry();
  const attribute = (name: string, items: number) => {
    const a = new THREE.BufferAttribute(new Float32Array(count * items), items);
    a.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a.array as Float32Array;
  };
  const pos = attribute('position', 3);
  const size = attribute('size', 1);
  const alpha = attribute('alpha', 1);
  const shade = attribute('shade', 1);
  const vel = new Float32Array(count * 3);
  const age = new Float32Array(count);
  const life = new Float32Array(count);
  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: kind.map }, color: { value: kind.color }, height: { value: 900 } },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  const viewport = new THREE.Vector4();
  points.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    material.uniforms.height!.value = viewport.w;
    material.uniformsNeedUpdate = true;
  };
  let next = 0;
  let alive = 0; // ile sekund jeszcze coś leci; potem nie ma czego liczyć

  return {
    points,
    spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, radius: number, seconds: number) {
      const i = next;
      next = (next + 1) % count;
      pos.set([x, y, z], i * 3);
      vel.set([vx, vy, vz], i * 3);
      size[i] = radius;
      shade[i] = 0.75 + Math.random() * 0.45;
      age[i] = 0;
      life[i] = seconds;
      alive = Math.max(alive, seconds + 0.1);
    },
    update(dt: number) {
      if (alive <= 0) return;
      alive -= dt;
      const keep = Math.max(0, 1 - kind.drag * dt);
      for (let i = 0; i < count; i++) {
        if (age[i]! >= life[i]!) {
          alpha[i] = 0;
          continue;
        }
        age[i] = age[i]! + dt;
        const k = i * 3;
        vel[k] = vel[k]! * keep;
        vel[k + 1] = vel[k + 1]! * keep - kind.gravity * dt;
        vel[k + 2] = vel[k + 2]! * keep;
        for (let c = 0; c < 3; c++) pos[k + c] = pos[k + c]! + vel[k + c]! * dt;
        // grudka, która spadła, zostaje w torze
        if (pos[k + 1]! < 0.02) {
          pos[k + 1] = 0.02;
          vel[k] = vel[k + 1] = vel[k + 2] = 0;
        }
        size[i] = size[i]! + kind.grow * dt;
        const t = age[i]! / life[i]!;
        alpha[i] = t >= 1 ? 0 : kind.opacity * Math.min(1, t * 8) * (1 - t * t);
      }
      for (const name of ['position', 'size', 'alpha', 'shade']) geometry.getAttribute(name)!.needsUpdate = true;
    },
    clear() {
      age.fill(1);
      life.fill(0);
      alpha.fill(0);
      geometry.getAttribute('alpha')!.needsUpdate = true;
      alive = 0;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      kind.map.dispose();
    },
  };
}

const spread = (width: number) => (Math.random() - 0.5) * width;
/** losowe zaokrąglenie: średnio tyle sztuk, ile wynosi `amount` */
const whole = (amount: number) => Math.floor(amount + Math.random());

/** Cząstki nie łapią światła sceny, więc dostają kolor nawierzchni już oświetlonej: słońce i niebo. */
const lit = (moisture: number, light: number) => shale(moisture, light).multiply(new THREE.Color(0.805, 0.76, 0.725));

export function createDust(clodCount: number, puffCount: number) {
  const group = new THREE.Group();
  const clods = createPool(clodCount, { color: lit(0.8, 0.95), map: clodSprite(), gravity: 9.81, drag: 0.9, grow: 0, opacity: 1.4 });
  const grit = createPool(clodCount, { color: lit(0.55, 1), map: gritSprite(), gravity: 7, drag: 1.4, grow: 0.7, opacity: 1 });
  const puffs = createPool(puffCount, { color: lit(0.3, 1), map: puffSprite(), gravity: -0.12, drag: 1.7, grow: 1.5, opacity: 0.5 });
  // wszystkie pule leżą w zerze układu, więc kolejność trzeba podać: pył, na nim pióropusz i grudki
  puffs.points.renderOrder = 1;
  grit.points.renderOrder = 2;
  clods.points.renderOrder = 3;
  group.add(puffs.points, grit.points, clods.points);
  // mniejsza pula to po prostu rzadsza szpryca
  const density = Math.min(1, clodCount / 1600);

  return {
    group,
    /**
     * Fontanna spod koła w punkcie (x, z); (dx, dz) to kierunek wyrzutu, (mx, mz) prędkość motocykla.
     * Grudki biorą jej część, bo inaczej kamera uciekałaby im w ułamek sekundy. `strength` 0..1,5
     */
    roost(x: number, z: number, dx: number, dz: number, mx: number, mz: number, strength: number, dt: number) {
      for (let n = whole(strength * 420 * density * dt); n > 0; n--) {
        const speed = 3 + Math.random() * 8;
        const up = 1 + Math.random() * Math.random() * 5;
        clods.spawn(
          x + spread(0.25), 0.1 + Math.random() * 0.15, z + spread(0.25),
          mx * 0.78 + dx * speed + spread(3), up, mz * 0.78 + dz * speed + spread(3),
          0.025 + Math.random() * Math.random() * 0.065, 0.5 + Math.random() * 0.7,
        );
      }
      // pióropusz trzyma się koła: bierze prawie całą prędkość motocykla i szybko gaśnie
      for (let n = whole(strength * 380 * density * dt); n > 0; n--) {
        const speed = 2 + Math.random() * 7;
        const up = 0.8 + Math.random() * 3.6 * Math.min(1, strength);
        // punkt startu rozsmarowany po drodze z tej klatki, żeby nie leciały osobne kępy
        const late = Math.random() * dt;
        grit.spawn(
          x - mx * late + spread(0.2), 0.08 + Math.random() * 0.2, z - mz * late + spread(0.2),
          mx * 0.86 + dx * speed + spread(2.4), up, mz * 0.86 + dz * speed + spread(2.4),
          0.12 + Math.random() * 0.16, 0.2 + Math.random() * 0.26,
        );
      }
      this.cloud(x + dx * 0.5, z + dz * 0.5, mx * 0.55 + dx * 2.5, mz * 0.55 + dz * 2.5, strength, dt);
    },
    /** Sam pył: przy bandzie, pod leżącym motocyklem. */
    cloud(x: number, z: number, vx: number, vz: number, strength: number, dt: number) {
      for (let n = whole(strength * 90 * density * dt); n > 0; n--) {
        puffs.spawn(
          x + spread(0.6), 0.25 + Math.random() * 0.3, z + spread(0.6),
          vx + spread(1.6), 0.3 + Math.random() * 0.8, vz + spread(1.6),
          0.45 + Math.random() * 0.5, 1.1 + Math.random() * 1.3,
        );
      }
    },
    update(dt: number) {
      clods.update(dt);
      grit.update(dt);
      puffs.update(dt);
    },
    clear() {
      clods.clear();
      grit.clear();
      puffs.clear();
    },
    dispose() {
      clods.dispose();
      grit.dispose();
      puffs.dispose();
    },
  };
}
