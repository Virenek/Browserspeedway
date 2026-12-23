import * as THREE from 'three';
import type { State } from '../sim/types';
import { risingFan, type Pose } from './figure';
import { box, pick } from './parts';

/*
 * Publiczność. Pierwsze rzędy to prawdziwe modele, dalsze to obrazki tego samego modelu zrobione przy
 * starcie gry, po dwa trójkąty na osobę: dzięki temu trybuny mogą być pełne także na telefonie.
 * Wstawanie i kołysanie liczy karta z czasu i nastroju, więc procesor nie rusza ani jednym kibicem.
 */

// ulica, nie karnawał: dużo ciemnych, szarych i białych ubrań, czasem coś w barwach klubu
const SHIRTS = [
  0x1b1c1f, 0x1b1c1f, 0x26282d, 0x23304d, 0x23304d, 0x3a3f47, 0x5b6068, 0x8b8f94, 0xd2d2cd, 0xd2d2cd, 0xc3c0b6,
  0x7a2a2a, 0x9c3a32, 0x35543b, 0x4a6488, 0x6f86a3, 0x8c7a5e, 0x5d4a3a, 0xb99a3f, 0xa85f33,
];
const TROUSERS = [0x2b3447, 0x2b3447, 0x1f2023, 0x33363b, 0x6b5b45, 0x3b4d68, 0x857a66];
const HAIR = [0x1c130d, 0x2a1b11, 0x4a2f1c, 0x7a5c35, 0x111111, 0x8d8a85, 0x5a3520];
const CAPS = [0x1a1b1e, 0xd6d4cd, 0x8f2f2a, 0x24355c, 0x3c5a41];
const SKIN = [0xd9a883, 0xc98f6b, 0xe2b795, 0xb97f5c];
const SEAT = 0.5; // wysokość ławki nad stopniem

export interface Place {
  at: THREE.Vector3;
  turn: number;
  row: number;
}

interface Fan {
  at: THREE.Vector3;
  size: number;
  turn: number;
  phase: number;
  outfit: number[]; // top, legs, hair, skin jako 0xRRGGBB
}

/** Wspólne dla obu wersji: kto wstał (0 siedzi, 1 stoi z rękami w górze) i kolory ubrania. */
const COMMON = `
  attribute float phase; attribute vec4 outfit;
  uniform float time, mood;
  // kolor spakowany w jedną liczbę (0xRRGGBB), bo karta daje tylko 16 atrybutów
  vec3 unpack(float c) {
    vec3 srgb = vec3(floor(c / 65536.0), mod(floor(c / 256.0), 256.0), mod(c, 256.0)) / 255.0;
    return pow(srgb, vec3(2.2));
  }
  // podrywa się tylko ta część kibiców, którą akurat poniosło
  float risen() { return smoothstep(-0.13, 0.13, sin(time * (0.5 + fract(phase) * 0.4) + phase) - 1.15 + mood); }`;

type Clock = Record<'time' | 'mood', THREE.IUniform<number>>;

/** `near`: pełny model; siatka płynnie przechodzi przez trzy pozy. */
function fanMaterial(clock: Clock) {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, clock);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${COMMON}
        attribute float zone; varying vec3 vCloth;
        attribute vec3 midPosition, midNormal, upPosition, upNormal;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float rise = risen(), toMid = clamp(rise * 2.0, 0.0, 1.0), toUp = clamp(rise * 2.0 - 1.0, 0.0, 1.0);
        vec3 objectNormal = normalize(mix(mix(normal, midNormal, toMid), upNormal, toUp));`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = mix(mix(position, midPosition, toMid), upPosition, toUp);
        transformed.y += max(0.0, rise * 4.0 - 3.0) * (1.0 - cos(time * 5.0 + phase)) * 0.015;
        vCloth = zone < 0.5 ? unpack(outfit.w) : zone < 1.5 ? unpack(outfit.x) : zone < 2.5 ? unpack(outfit.y)
          : zone < 3.5 ? vec3(0.008) : zone < 4.5 ? unpack(outfit.z) : vec3(0.015, 0.008, 0.005);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCloth;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vCloth;');
  };
  material.customProgramCacheKey = () => 'kibic';
  return material;
}

/* ---- obrazki dalszych rzędów ---- */

const POSES: Pose[] = ['sit', 'sitFolded'];
const FRAMES = 5; // etapy wstawania
const ANGLES = 3; // z przodu, ukosem, z boku
const VIEW = { width: 1.1, below: 0.58, above: 1.72 }; // m wokół miednicy, które mieszczą się w kadrze
const TALL = VIEW.below + VIEW.above;
const SEATED = 0.64; // siedzący zajmuje tylko dół kadru

const sheets = new WeakMap<THREE.WebGLRenderer, Promise<THREE.Texture>>();

/**
 * Arkusz kibiców: kolumny to etapy wstawania, wiersze to kąty dla każdej pozy. Zamiast barw trzyma
 * strefy ubioru (r bluza, g spodnie, b skóra, reszta włosy) pomnożone przez światło, więc każdy
 * kibic dostaje własne kolory.
 */
function fanSheet(renderer: THREE.WebGLRenderer) {
  const ready = sheets.get(renderer);
  if (ready) return ready;
  const cell = { w: 88, h: Math.round((88 * TALL) / VIEW.width) };
  const made = Promise.all(POSES.map((pose) => risingFan(pose, false))).then((models) => {
    const target = new THREE.WebGLRenderTarget(cell.w * FRAMES, cell.h * ANGLES * POSES.length, {
      samples: 4,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    const material = new THREE.ShaderMaterial({
      uniforms: { rise: { value: 0 } },
      vertexShader: `
        attribute float zone; attribute vec3 midPosition, midNormal, upPosition, upNormal;
        uniform float rise; varying vec3 vZone, vLit;
        void main() {
          float toMid = clamp(rise * 2.0, 0.0, 1.0), toUp = clamp(rise * 2.0 - 1.0, 0.0, 1.0);
          vec3 p = mix(mix(position, midPosition, toMid), upPosition, toUp);
          vLit = normalMatrix * normalize(mix(mix(normal, midNormal, toMid), upNormal, toUp));
          vZone = vec3(zone > 0.5 && zone < 1.5, zone > 1.5 && zone < 2.5, zone < 0.5);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vZone, vLit;
        void main() {
          float light = 0.52 + 0.48 * clamp(dot(normalize(vLit), normalize(vec3(0.3, 0.75, 0.6))), 0.0, 1.0);
          gl_FragColor = vec4(vZone * light, 1.0);
        }`,
    });
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-VIEW.width / 2, VIEW.width / 2, VIEW.above, -VIEW.below, 0.1, 10);
    camera.position.z = 5;
    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    const clear = { color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.autoClear = false;
    models.forEach((geometry, p) => {
      const mesh = new THREE.Mesh(geometry, material);
      scene.add(mesh);
      for (let angle = 0; angle < ANGLES; angle++) {
        mesh.rotation.y = (-angle * Math.PI) / 2 / (ANGLES - 1);
        for (let frame = 0; frame < FRAMES; frame++) {
          material.uniforms.rise!.value = frame / (FRAMES - 1);
          target.viewport.set(frame * cell.w, (p * ANGLES + angle) * cell.h, cell.w, cell.h);
          renderer.setRenderTarget(target); // dopiero to przenosi nowy kadr do karty
          renderer.render(scene, camera);
        }
      }
      mesh.removeFromParent();
      geometry.dispose();
    });
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    renderer.setClearColor(clear.color, clear.alpha);
    material.dispose();
    return target.texture;
  });
  sheets.set(renderer, made);
  return made;
}

function cardMaterial(clock: Clock) {
  const material = new THREE.MeshLambertMaterial({ alphaTest: 0.45, alphaToCoverage: true });
  const sheet: THREE.IUniform<THREE.Texture | null> = { value: null };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, clock, { sheet });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${COMMON}
        attribute vec4 spot; // miednica i wzrost
        attribute vec2 facing; // kierunek twarzy i poza
        varying vec2 vSheet; varying vec3 vTop, vLegs, vHair, vSkin;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float rise = risen();
        vec3 ahead = vec3(sin(facing.x), 0.0, cos(facing.x));
        vec3 toEye = normalize(vec3(cameraPosition.x - spot.x, 0.0, cameraPosition.z - spot.z));
        vec3 across = vec3(toEye.z, 0.0, -toEye.x);
        vec3 objectNormal = normalize(ahead * 0.6 + toEye * 0.3 + vec3(0.0, 0.75, 0.0));`,
      )
      .replace(
        '#include <begin_vertex>',
        `float tall = rise > 0.12 ? 1.0 : ${SEATED};
        vec3 transformed = spot.xyz + (across * position.x * ${VIEW.width} + vec3(0.0, position.y * tall * ${TALL.toFixed(3)} - ${VIEW.below}, 0.0)) * spot.w;
        // z którego kąta widać kibica; druga strona to odbicie
        float side = dot(ahead, across);
        float angle = floor(acos(clamp(dot(ahead, toEye), 0.0, 1.0)) / 1.5708 * ${ANGLES - 1}.0 + 0.5);
        float u = side < 0.0 ? uv.x : 1.0 - uv.x;
        vSheet = vec2((floor(rise * ${FRAMES - 1}.0 + 0.5) + u) / ${FRAMES}.0, (facing.y * ${ANGLES}.0 + angle + uv.y * tall) / ${ANGLES * POSES.length}.0);
        vTop = unpack(outfit.x); vLegs = unpack(outfit.y); vHair = unpack(outfit.z); vSkin = unpack(outfit.w);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D sheet; varying vec2 vSheet; varying vec3 vTop, vLegs, vHair, vSkin;`,
      )
      .replace(
        '#include <color_fragment>',
        `vec4 part = texture2D(sheet, vSheet);
        float dressed = part.r + part.g + part.b;
        vec3 cloth = vTop * part.r + vLegs * part.g + vSkin * part.b + vHair * max(0.0, part.a - dressed * 1.9) * 0.8;
        vec2 texel = fwidth(vSheet) * vec2(textureSize(sheet, 0));
        diffuseColor = vec4(cloth / max(part.a, 0.05), min(1.0, part.a * (1.0 + 0.2 * max(0.0, log2(max(texel.x, texel.y))))));`,
      );
  };
  material.customProgramCacheKey = () => 'kibic-obrazek';
  return { material, sheet };
}

const SECTORS = 8; // modele dzielone wokół stadionu, żeby karta pomijała te za plecami

/**
 * `light`: lżejszy model kibica z bliska, `rows`: ile pierwszych rzędów to modele,
 * `share`: jaka część kibiców przychodzi.
 */
export function createCrowd(renderer: THREE.WebGLRenderer, light: boolean, rows: number, share: number) {
  const group = new THREE.Group();
  const clock: Clock = { time: { value: 0 }, mood: { value: 0.15 } };
  const near: Fan[] = [];
  const far: Fan[] = [];

  /** Sadza po jednym kibicu w każdym miejscu; `turn` to kierunek twarzy. */
  function seat(places: Place[]) {
    for (const { at, turn, row } of places) {
      if (Math.random() > share) continue;
      (row < rows ? near : far).push({
        at,
        size: 0.9 + Math.random() * 0.12,
        turn: turn + (Math.random() - 0.5) * 0.5,
        phase: Math.random() * Math.PI * 2,
        outfit: [pick(SHIRTS), pick(TROUSERS), Math.random() < 0.24 ? pick(CAPS) : pick(HAIR), pick(SKIN)],
      });
    }
  }

  const attribute = (list: Fan[], size: number, of: (fan: Fan) => number[]) =>
    new THREE.InstancedBufferAttribute(Float32Array.from(list.flatMap(of)), size);

  /** Po ustawieniu wszystkich trybun: buduje siatki. */
  function finish() {
    const material = fanMaterial(clock);
    const matrix = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    POSES.forEach((pose, p) => {
      const model = near.length ? risingFan(pose, light) : undefined;
      for (let sector = 0; sector < SECTORS; sector++) {
        const fans = near.filter((fan, n) => n % POSES.length === p && Math.floor((Math.atan2(fan.at.z, fan.at.x) / Math.PI / 2 + 0.5) * SECTORS) % SECTORS === sector);
        if (!fans.length) continue;
        const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), material, fans.length);
        fans.forEach((fan, n) => mesh.setMatrixAt(n, matrix.compose(fan.at, q.setFromAxisAngle(up, fan.turn), new THREE.Vector3().setScalar(fan.size))));
        mesh.boundingSphere = new THREE.Box3().setFromPoints(fans.map((fan) => fan.at)).expandByScalar(2).getBoundingSphere(new THREE.Sphere());
        mesh.visible = false; // do czasu wczytania modelu
        group.add(mesh);
        model!
          .then((shared) => {
            const geometry = shared.clone();
            geometry.setAttribute('outfit', attribute(fans, 4, (fan) => fan.outfit));
            geometry.setAttribute('phase', attribute(fans, 1, (fan) => [fan.phase]));
            mesh.geometry = geometry;
            mesh.visible = true;
          })
          .catch((e) => console.error('Nie udało się wczytać modelu kibica', e));
      }
    });

    if (!far.length) return;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = far.length;
    g.setAttribute('spot', attribute(far, 4, (fan) => [fan.at.x, fan.at.y, fan.at.z, fan.size]));
    g.setAttribute('facing', attribute(far, 2, (fan) => [fan.turn, Math.floor(Math.random() * POSES.length)]));
    g.setAttribute('outfit', attribute(far, 4, (fan) => fan.outfit));
    g.setAttribute('phase', attribute(far, 1, (fan) => [fan.phase]));
    const { material: card, sheet } = cardMaterial(clock);
    const mesh = new THREE.Mesh(g, card);
    mesh.frustumCulled = false; // siedzą dookoła toru
    mesh.userData.ready = true; // bake ma jej nie sklejać
    mesh.visible = false;
    group.add(mesh);
    fanSheet(renderer)
      .then((texture) => {
        sheet.value = texture;
        mesh.visible = true;
      })
      .catch((e) => console.error('Nie udało się przygotować publiczności', e));
  }

  /** Prosta trybuna. Lokalnie: rzędy rosną w +z, przód patrzy w -z. */
  function stand(length: number, x: number, z: number, turn: number, roof: boolean, ROWS = 7) {
    const s = new THREE.Group();
    s.position.set(x, 0, z);
    s.rotation.y = turn;
    s.updateMatrix();
    group.add(s);
    for (let row = 0; row < ROWS; row++) {
      box(s, row % 2 ? 0x8a8d93 : 0xa3a6ac, [length, 0.9, 1.6], 0, 0.45 + row * 0.9, row * 1.6);
    }
    box(s, 0x2f5d9e, [length, 1, 0.15], 0, 0.5, -0.9); // barierka
    // z tyłu: zadaszone mają pełną ścianę, otwarte tylko słupy i barierkę
    if (roof) box(s, 0x70747c, [length, ROWS * 0.9 + 1, 0.3], 0, (ROWS * 0.9 + 1) / 2, ROWS * 1.6 - 0.6);
    else {
      box(s, 0x3a4150, [length, 0.12, 0.12], 0, ROWS * 0.9 + 0.9, ROWS * 1.6 - 0.8);
      for (let px = -length / 2; px <= length / 2; px += 4) box(s, 0x3a4150, [0.15, ROWS * 0.9 + 0.9, 0.15], px, (ROWS * 0.9 + 0.9) / 2, ROWS * 1.6 - 0.8);
    }
    const places: Place[] = [];
    const perRow = Math.floor(length / 0.62);
    for (let row = 0; row < ROWS; row++) {
      // ławka wzdłuż rzędu
      box(s, 0x2f5d9e, [length, 0.08, 0.42], 0, 0.9 + row * 0.9 + SEAT - 0.13, row * 1.6 + 0.25);
      for (let i = 0; i < perRow; i++) {
        const along = -length / 2 + i * 0.62 + 0.4;
        const stairs = Math.abs(((along + length / 2) % 20) - 10) < 0.9;
        if (stairs || Math.random() < 0.16) continue;
        const at = new THREE.Vector3(along + (Math.random() - 0.5) * 0.12, 0.9 + row * 0.9 + SEAT, row * 1.6 + 0.2);
        places.push({ at: at.applyMatrix4(s.matrix), turn: turn + Math.PI, row }); // twarzą do toru
      }
    }
    // schody między sektorami
    for (let sx = -length / 2 + 10; sx < length / 2 - 4; sx += 20) {
      for (let row = 0; row < ROWS; row++) {
        box(s, 0xb7b6b0, [1.3, 0.45, 0.7], sx, 1.13 + row * 0.9, row * 1.6 + 0.45);
        box(s, 0xc7a93a, [1.3, 0.03, 0.08], sx, 1.37 + row * 0.9, row * 1.6 + 0.12);
      }
    }
    seat(places);
    if (!roof) return;
    const top = ROWS * 0.9 + 3;
    box(s, 0x3a4150, [length + 2, 0.3, ROWS * 1.6 + 1], 0, top, ROWS * 0.8);
    box(s, 0xc22f2f, [length + 2, 0.6, 0.2], 0, top, -0.6);
    for (let i = 0; i <= 6; i++) {
      box(s, 0x3a4150, [0.25, top, 0.25], -length / 2 + (i * length) / 6, top / 2, ROWS * 1.6);
    }
  }

  return {
    group,
    stand,
    seat,
    finish,
    update(state: State, dt: number) {
      clock.time.value += dt;
      const excited =
        state.phase === 'finished' ||
        (state.phase === 'racing' && (state.time - state.tapeUpAt < 5 || state.bikes.some((b) => b.lapTimes.length >= 3)));
      clock.mood.value += ((excited ? 1 : 0.15) - clock.mood.value) * Math.min(1, dt * 2);
    },
  };
}
