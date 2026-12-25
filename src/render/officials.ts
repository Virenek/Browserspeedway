import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius, pointOnTrack, trackLength } from '../sim/track';
import type { State } from '../sim/types';
import { wrapAngle } from '../sim/math';
import { standingPerson, type Outfit } from './figure';
import { flagSignals, type Signal } from './flags';
import { box, mesh } from './parts';
import type { StadiumShade } from './stadiumShade';
import { createAmbulance } from './vehicles';
import { createWalker, type Walker } from './walk';

/** Człowiek w czapce przodem do +x. Model dochodzi po wczytaniu, stąd pusta grupa na start. */
function person(outfit: Outfit, cap: number, light: boolean, shade: StadiumShade, ready?: (body: THREE.Object3D) => void) {
  const root = new THREE.Group();
  standingPerson(outfit, light)
    .then(({ root: figure, body }) => {
      root.add(figure);
      root.updateMatrixWorld(true);
      // czapka z daszkiem siada na głowie
      const head = root.worldToLocal(body.getObjectByName('Head')!.getWorldPosition(new THREE.Vector3()));
      const dome = new THREE.SphereGeometry(0.135, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      mesh(root, dome, cap, head.x + 0.015, head.y + 0.135, head.z);
      box(root, cap, [0.11, 0.015, 0.15], head.x + 0.17, head.y + 0.14, head.z);
      root.traverse((o) => {
        o.castShadow = true;
        if (o instanceof THREE.Mesh) shade.receive(o.material);
      });
      ready?.(body);
    })
    .catch((e) => console.error('Nie udało się wczytać modelu postaci', e));
  return root;
}

/** Ustawia kość w kierunku podanym w układzie świata (kierunki dla modelu przodem do +z). */
function raise(body: THREE.Object3D, bone: THREE.Object3D, child: THREE.Object3D, to: [number, number, number]) {
  const from = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
  const target = new THREE.Vector3(...to).normalize().applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parent.invert().multiply(new THREE.Quaternion().setFromUnitVectors(from, target)).multiply(world));
  bone.updateWorldMatrix(false, true);
}

type Cloth = 'lastLap' | 'finish' | 'red';

/** wspólne dla wszystkich flag i przebudów toru */
const painted = new Map<Cloth, THREE.Texture>();
function flagTexture(kind: Cloth) {
  let t = painted.get(kind);
  if (!t) painted.set(kind, (t = paintFlag(kind)));
  return t;
}

/** Czerwona, żółta z czarnym krzyżem po przekątnych (ostatnie okrążenie) i szachownica (meta). */
function paintFlag(kind: Cloth) {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = kind === 'red' ? '#d4141c' : kind === 'lastLap' ? '#f6cf0e' : '#f4f4f2';
  ctx.fillRect(0, 0, 192, 128);
  if (kind === 'lastLap') {
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(192, 128);
    ctx.moveTo(192, 0);
    ctx.lineTo(0, 128);
    ctx.stroke();
  } else if (kind === 'finish') {
    ctx.fillStyle = '#141414';
    for (let x = 0; x < 6; x++) {
      for (let y = 0; y < 4; y++) if ((x + y) % 2) ctx.fillRect(x * 32, y * 32, 32, 32);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const WIDTH = 0.95;
const WALK_TIME = 1.5; // s, z taśmy na murawę
const STEPS = 3;

/** Flaga na drzewcu; uchwyt w (0, 0, 0), materiał powiewa w stronę +z. */
function createFlag() {
  const root = new THREE.Group();
  box(root, 0xe4e6ea, [0.028, 1.15, 0.028], 0, 0.42, 0);
  const geometry = new THREE.PlaneGeometry(WIDTH, 0.64, 14, 4);
  geometry.rotateY(-Math.PI / 2);
  geometry.translate(0, 0.66, WIDTH / 2 + 0.01);
  const rest = Float32Array.from(geometry.getAttribute('position').array);
  const textures = { red: flagTexture('red'), lastLap: flagTexture('lastLap'), finish: flagTexture('finish') };
  const material = new THREE.MeshLambertMaterial({ map: textures.red, side: THREE.DoubleSide, emissive: 0x222222 });
  const cloth = new THREE.Mesh(geometry, material);
  cloth.frustumCulled = false;
  cloth.castShadow = true;
  root.add(cloth);
  return {
    root,
    cloth,
    /** `raised` false: flaga zwinięta przy drzewcu */
    show(kind: Cloth, raised: boolean, time: number) {
      material.map = textures[kind];
      material.emissiveMap = textures[kind];
      const p = geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const z = rest[i * 3 + 2]!;
        const y = rest[i * 3 + 1]!;
        if (raised) p.setXYZ(i, Math.sin(z * 6.5 - time * 11 + y * 2) * 0.13 * z, y, z);
        else p.setXYZ(i, Math.sin(z * 30) * 0.02, y - z * 0.45, z * 0.14);
      }
      p.needsUpdate = true;
    },
  };
}

interface Marshal {
  root: THREE.Group;
  body?: THREE.Object3D;
  flag: ReturnType<typeof createFlag>;
}

function marshal(outfit: Outfit, cap: number, light: boolean, shade: StadiumShade): Marshal {
  const m: Marshal = { root: new THREE.Group(), flag: createFlag() };
  m.root = person(outfit, cap, light, shade, (body) => {
    m.body = body;
  });
  m.root.add(m.flag.root);
  return m;
}

/** Ręka z flagą: w górze i macha ósemką albo wzdłuż ciała (`sway`: wymach w marszu). `side` to „r” albo „l”. */
function arm(body: THREE.Object3D, side: 'r' | 'l', up: boolean, time: number, sway = 0) {
  const upper = body.getObjectByName(`upperarm_${side}`)!;
  const lower = body.getObjectByName(`lowerarm_${side}`)!;
  const hand = body.getObjectByName(`hand_${side}`)!;
  const out = side === 'r' ? -1 : 1;
  const swing = Math.sin(time * 7) * 0.55;
  raise(body, upper, lower, up ? [0.45 * out + swing * 0.5, 0.75, 0.35] : [0.2 * out, -1, sway]);
  raise(body, lower, hand, up ? [swing, 1, 0.2 + Math.cos(time * 14) * 0.12] : [0.05 * out, -1, 0.2 + sway * 1.3]);
  return { hand, swing };
}

/**
 * Kierownik startu przy linii, sędziowie wirażowi z czerwonymi flagami, ratownicy i karetka.
 * Flagi idą za przepisami (flags.ts), a po upadku karetka włącza koguta.
 */
/** `light`: prostsze sylwetki dalszych postaci na słabszych poziomach jakości. */
export function createOfficials(cfg: Config, light: boolean, shade: StadiumShade) {
  const group = new THREE.Group();
  const length = trackLength(cfg);

  /** punkt toru i kąt patrzenia na zewnątrz (ku torowi z murawy) */
  const spot = (s: number, offset: number) => {
    const p = pointOnTrack(cfg, s, offset);
    const out = pointOnTrack(cfg, s, offset + 1);
    return { x: p.x, z: -p.y, out: Math.atan2(out.y - p.y, out.x - p.x), travel: p.heading };
  };
  const place = (object: THREE.Object3D, s: number, offset: number) => {
    const at = spot(s, offset);
    object.position.set(at.x, 0, at.z);
    object.rotation.y = at.out;
    group.add(object);
  };

  // po trzech na każdym łuku
  const marshals = [0.135, 0.2, 0.365, 0.635, 0.7, 0.865].map((s) => {
    const m = marshal({ top: 0x2a2e37, legs: 0x22252c, hair: 0x4a2f1c, skin: 0xd9a07a, vest: 0xf07800 }, 0xf5f5f5, light, shade);
    place(m.root, s, -4.6);
    return m;
  });

  // kierownik startu: flaga w prawej ręce, tarcza w kolorze kasku w lewej
  const starter = marshal({ top: 0x22252c, legs: 0x22252c, hair: 0x111111, skin: 0xc98f6b, vest: 0xf0d000 }, 0x22252c, false, shade);
  const disc = new THREE.Group();
  const discFace = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.34, 28), discFace);
  face.position.y = 0.55;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.025, 8, 28), new THREE.MeshLambertMaterial({ color: 0x17181b }));
  rim.position.y = 0.55;
  box(disc, 0x2b2e34, [0.035, 0.4, 0.035], 0, 0.08, 0);
  disc.add(face, rim);
  disc.visible = false;
  starter.root.add(disc);
  group.add(starter.root);
  // przed startem stoi przy krawędzi przed taśmą, po zielonym świetle schodzi na murawę
  const atTapes = spot(0.006, -0.55);
  const atLine = spot(0.006, -2.1);
  // kierunek marszu na murawę, w tej samej konwencji co rotation.y
  const outward = Math.atan2(atTapes.z - atLine.z, atLine.x - atTapes.x);
  let back = 0; // 0 przy taśmie, 1 na murawie
  let facing: number | undefined;
  let phase: State['phase'] = 'ready';
  let walker: Walker | undefined;

  // zespoły medyczne przy szczytach łuków: dwoje ratowników, nosze i torba
  for (const s of [0.25, 0.75]) {
    const team = new THREE.Group();
    for (const z of [-0.9, 0.9]) {
      const medic = person({ top: 0xc81e1e, legs: 0x1b2440, hair: 0x1c130d, skin: 0xe2b08c, vest: 0xc81e1e }, 0xf5f5f5, light, shade);
      medic.position.z = z;
      team.add(medic);
      // zielony krzyż na piersi
      box(medic, 0x1f9d55, [0.02, 0.16, 0.05], 0.175, 1.33, 0.07);
      box(medic, 0x1f9d55, [0.02, 0.05, 0.16], 0.175, 1.33, 0.07);
    }
    box(team, 0xf07800, [0.55, 0.12, 1.9], -0.9, 0.12, 0);
    for (const z of [-1.05, 1.05]) box(team, 0x777c85, [0.45, 0.05, 0.25], -0.9, 0.14, z);
    box(team, 0x1f9d55, [0.35, 0.28, 0.5], 0.5, 0.14, 0);
    place(team, s, -5.5);
  }

  const { group: ambulance, beacons: lights } = createAmbulance();
  ambulance.position.set(-cfg.track.straightLength / 2 + 8, 0, innerRadius(cfg) - 14);
  ambulance.rotation.y = -0.35; // ukośnie, gotowa do wyjazdu
  group.add(ambulance);

  let time = 0;
  let shown: Signal = 'none';
  return {
    group,
    /** części, które się ruszają albo świecą, więc nie wolno ich sklejać */
    moving: [...[...marshals, starter].flatMap((m) => m.flag.root.children), ...disc.children, ...lights],
    /** `colors`: kolory kasków w kolejności motocykli */
    update(state: State, dt: number, colors: string[]) {
      time += dt;
      const signals = flagSignals(state, cfg.race.laps, length);

      marshals.forEach((m, i) => {
        if (!m.body) return;
        const up = signals.red;
        const t = time + i * 0.37;
        const { hand, swing } = arm(m.body, 'r', up, t);
        m.flag.root.position.copy(m.root.worldToLocal(hand.getWorldPosition(new THREE.Vector3())));
        m.flag.root.rotation.x = up ? swing * 0.8 : Math.PI - 0.15;
        m.flag.show('red', up, t);
      });

      // po zielonym świetle odchodzi na murawę, po falstarcie wraca; nowy bieg stawia go od razu
      const stepping = state.phase !== 'ready';
      const restart = !stepping && phase !== 'ready' && phase !== 'falseStart';
      phase = state.phase;
      if (restart) {
        back = 0;
        facing = undefined;
      }
      const was = back;
      back = Math.min(1, Math.max(0, back + (stepping ? dt : -dt) / WALK_TIME));
      const walking = back !== was;
      // rusza i staje łagodnie
      const eased = (t: number) => t * t * (3 - 2 * t);
      const gone = eased(back);
      const speed = walking && dt > 0 ? Math.abs(gone - eased(was)) / dt * WALK_TIME : 0;
      const root = starter.root;
      root.position.set(atTapes.x + (atLine.x - atTapes.x) * gone, 0, atTapes.z + (atLine.z - atTapes.z) * gone);
      const waving = signals.starter !== 'none';
      if (waving) shown = signals.starter;
      // twarzą do nadjeżdżających, gdy macha; przed startem w stronę zawodników, potem w tor
      const oncoming = atLine.travel + Math.PI + Math.PI / 4;
      const idle = waving || state.phase === 'ready' || state.phase === 'set' ? oncoming : atLine.out;
      // idąc patrzy przed siebie; pod koniec drogi już się obraca z powrotem
      const target = walking && (stepping ? back < 0.85 : back > 0.15) ? outward + (stepping ? 0 : Math.PI) : idle;
      if (facing === undefined) facing = target;
      const turnBy = wrapAngle(target - facing);
      facing += Math.sign(turnBy) * Math.min(Math.abs(turnBy), 7 * dt);
      root.rotation.y = facing;
      if (!starter.body) return;
      walker ??= createWalker(starter.body);
      const sway = walker.step(gone * STEPS * Math.PI, Math.min(1, speed), root);
      const { hand, swing } = arm(starter.body, 'r', waving, time, -sway);
      starter.flag.root.position.copy(root.worldToLocal(hand.getWorldPosition(new THREE.Vector3())));
      starter.flag.root.rotation.x = waving ? swing * 0.9 : Math.PI - 0.15;
      starter.flag.root.visible = waving || shown !== 'none';
      if (shown !== 'none') starter.flag.show(shown, waving, time);
      if (state.phase === 'ready') shown = 'none';

      disc.visible = signals.disc !== null;
      const other = arm(starter.body, 'l', disc.visible, 0, sway);
      if (signals.disc !== null) {
        discFace.color.set(colors[signals.disc] ?? '#ffffff');
        disc.position.copy(root.worldToLocal(other.hand.getWorldPosition(new THREE.Vector3())));
        disc.rotation.y = Math.PI / 2;
      }

      const down = state.bikes.some((b) => b.fallen && !b.absent) && state.phase !== 'ready' && state.phase !== 'set';
      lights.forEach((light, i) => {
        const on = down && Math.floor(time * 6) % 2 === i;
        light.material.emissive.set(on ? 0x2060ff : 0x000000);
      });
    },
  };
}
