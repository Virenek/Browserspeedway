import * as THREE from 'three';
import type { Profile } from './quality';

/*
 * Późne popołudnie: niskie, ciepłe słońce, chłodne światło z nieba i odbite od toru.
 * Jeden kierunek słońca dla światła, cieni i tarczy na niebie.
 */
export const SUN = new THREE.Vector3(0.62, 0.6, 0.5).normalize();
export const HORIZON = 0xc3c9cc;

/** ile koloru zostaje: 1 to pełne nasycenie */
const SATURATION = 0.74;

/**
 * Stonowany obraz jak z kamery, a nie z gry. Liczone w shaderze przy okazji mapowania tonów,
 * więc nie kosztuje dodatkowego przebiegu po ekranie.
 */
function muteColors() {
  const identity = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    identity,
    `vec3 CustomToneMapping( vec3 color ) {
      color = NeutralToneMapping( color );
      return mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, ${SATURATION} );
    }`,
  );
}

const SHADOW_HALF = 26; // m: cienie liczone są w kwadracie wokół zawodnika

export function createLight(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  muteColors();
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  scene.background = new THREE.Color(HORIZON);
  scene.fog = new THREE.Fog(HORIZON, 25, 600);
  scene.add(new THREE.HemisphereLight(0xd4dde8, 0x857262, 1.75));
  const sun = new THREE.DirectionalLight(0xffeace, 2.3);
  const camera = sun.shadow.camera;
  camera.left = camera.bottom = -SHADOW_HALF;
  camera.right = camera.top = SHADOW_HALF;
  // bliska płaszczyzna odcina to, co wisi wyżej niż ok. 13 m: cienie lamp i dachów leżały jak plamy
  camera.near = 48;
  camera.far = 110;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);

  const follow = (x: number, z: number) => {
    // skok co teksel, żeby krawędzie cieni nie pełzały przy ruchu kamery
    const step = (SHADOW_HALF * 2) / (sun.shadow.mapSize.x || 1024);
    sun.target.position.set(Math.round(x / step) * step, 0, Math.round(z / step) * step);
    sun.position.copy(SUN).multiplyScalar(70).add(sun.target.position);
  };
  follow(0, 0);

  return {
    follow,
    apply(profile: Profile) {
      const on = profile.shadows > 0;
      const changed = renderer.shadowMap.enabled !== on;
      renderer.shadowMap.enabled = on;
      sun.castShadow = on;
      if (on && sun.shadow.mapSize.x !== profile.shadows) {
        sun.shadow.mapSize.set(profile.shadows, profile.shadows);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      // włączenie cieni zmienia shadery
      if (changed) {
        scene.traverse((o) => {
          if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) m.needsUpdate = true;
        });
      }
    },
  };
}

/** Szum wartościowy 3D; na walcu daje chmury bez szwu dookoła nieba. */
function valueNoise() {
  const table = Float32Array.from({ length: 4096 }, () => Math.random());
  const at = (x: number, y: number, z: number) => table[(x * 157 + y * 2113 + z * 61) & 4095]!;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const lerp = THREE.MathUtils.lerp;
  return (x: number, y: number, z: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const tx = smooth(x - xi);
    const ty = smooth(y - yi);
    const tz = smooth(z - zi);
    const plane = (k: number) =>
      lerp(lerp(at(xi, yi, k), at(xi + 1, yi, k), tx), lerp(at(xi, yi + 1, k), at(xi + 1, yi + 1, k), tx), ty);
    return lerp(plane(zi), plane(zi + 1), tz);
  };
}

/** Niebo z gradientem, słońcem i kłębiastymi chmurami; nie łapie mgły i jest zawsze w tle. */
export function createSky() {
  const width = 1024;
  const height = 512;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  const noise = valueNoise();
  const img = ctx.createImageData(width, height);
  const horizon = new THREE.Color(HORIZON).convertLinearToSRGB();
  const zenith = [112, 134, 160];
  const low = [horizon.r * 255, horizon.g * 255, horizon.b * 255];
  for (let y = 0; y < height; y++) {
    const elevation = Math.max(0, 1 - y / (height / 2)); // 0 na horyzoncie, 1 w zenicie
    const sky = Math.min(1, elevation * 1.7) ** 0.7;
    // chmury w perspektywie: nad horyzontem gęściej ułożone i spłaszczone
    const far = 1 / (elevation * 0.9 + 0.16);
    for (let x = 0; x < width; x++) {
      const a = (x / width) * Math.PI * 2;
      let cover = 0;
      let lit = 0;
      if (y < height / 2) {
        let sum = 0;
        let weight = 0.55;
        let scale = 1;
        for (let octave = 0; octave < 5; octave++) {
          sum += weight * noise(Math.cos(a) * far * scale * 1.3 + 9, Math.sin(a) * far * scale * 1.3 + 9, elevation * scale * 7);
          weight *= 0.52;
          scale *= 2.1;
        }
        cover = THREE.MathUtils.smoothstep(sum, 0.5, 0.74) * THREE.MathUtils.smoothstep(elevation, 0.01, 0.16);
        lit = THREE.MathUtils.smoothstep(sum, 0.56, 0.86);
      }
      const at = (y * width + x) * 4;
      const cloud = [250 - lit * 62, 247 - lit * 58, 244 - lit * 44]; // gęsty środek ma szary spód
      for (let k = 0; k < 3; k++) {
        const base = low[k]! + (zenith[k]! - low[k]!) * sky;
        img.data[at + k] = base + (cloud[k]! - base) * cover * 0.92;
      }
      img.data[at + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // poświata wokół słońca w tym samym miejscu, z którego świeci światło
  const u = (Math.atan2(SUN.z, -SUN.x) / (Math.PI * 2) + 1) % 1;
  const v = Math.acos(SUN.y) / Math.PI;
  for (const wrap of [-width, 0, width]) {
    const glow = ctx.createRadialGradient(u * width + wrap, v * height, 0, u * width + wrap, v * height, 90);
    glow.addColorStop(0, 'rgba(255,252,235,1)');
    glow.addColorStop(0.07, 'rgba(255,244,210,0.9)');
    glow.addColorStop(1, 'rgba(255,236,200,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(u * width + wrap - 90, v * height - 90, 180, 180);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  return new THREE.Mesh(
    new THREE.SphereGeometry(700, 48, 24),
    new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }),
  );
}
