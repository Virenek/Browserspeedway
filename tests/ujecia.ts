/**
 * Stanowisko do porównywania wyglądu: bieg botów rysowany prawdziwym widokiem gry, a w wybranej
 * chwili zdjęcia z kilku stałych ujęć. Tylko do `npm run dev`; uruchamia je scripts/ujecia.mjs.
 */
import * as THREE from 'three';
import { createView } from '../src/render/scene';
import { defaultConfig } from '../src/sim/config';
import { createState, DT, step } from '../src/sim/sim';
import { innerRadius, pointOnTrack } from '../src/sim/track';
import { TRACKS } from '../src/sim/tracks';
import type { Bike, State } from '../src/sim/types';

const params = new URLSearchParams(location.search);
const cfg = defaultConfig();
Object.assign(cfg.track, TRACKS[Number(params.get('tor') ?? 0)]!.dims);
localStorage.setItem('zuzel.quality', params.get('jakosc') ?? 'high');
const view = createView(cfg);
const { renderer, scene } = view.debug;

type V3 = [number, number, number];
type Shot = { at: V3; to: V3; fov: number; near?: number };

/** Kamera względem motocykla: metry za nim, w prawo i nad torem. */
const beside = (back: number, right: number, height: number, ahead: number, look: number, fov = 45) => (b: Bike): Shot => {
  const a = b.heading;
  return {
    at: [b.x - Math.cos(a) * back + Math.sin(a) * right, height, -(b.y - Math.sin(a) * back - Math.cos(a) * right)],
    to: [b.x + Math.cos(a) * ahead, look, -(b.y + Math.sin(a) * ahead)],
    fov,
  };
};
/** Kamera nad punktem okrążenia `s`, `off` metrów od krawężnika, patrzy `ahead` okrążenia dalej. */
const spot = (s: number, off: number, height: number, ahead: number, to: number, fov: number) => (): Shot => {
  const p = pointOnTrack(cfg, s, off);
  const q = pointOnTrack(cfg, s + ahead, to);
  return { at: [p.x, height, -p.y], to: [q.x, 0, -q.y], fov };
};
const end = cfg.track.straightLength / 2 + innerRadius(cfg);

const SHOTS: Record<string, (b: Bike) => Shot> = {
  blisko: beside(2.6, 1.4, 1.1, -0.4, 0.2),
  kolo: beside(1.9, 0.7, 0.6, -1, 0.05, 40),
  // motocykl i zawodnik z bliska; ujęcia trzymają się kierunku motocykla
  tyl: beside(2.7, 0.5, 1.35, 0, 0.7, 42),
  bok: beside(-0.1, 2.7, 1.0, 0, 0.62, 42),
  lewy: beside(-0.1, -2.7, 1.0, 0, 0.62, 42),
  przod: beside(-2.6, 0.9, 1.15, 0, 0.7, 42),
  silnik: beside(-0.15, 1.25, 0.75, 0, 0.45, 42),
  kask: beside(-0.95, 0.75, 1.35, -0.1, 1.15, 38),
  grzbiet: beside(1.5, 0.5, 1.5, 0, 1.0, 38),
  noga: beside(0.1, 1.7, 0.9, -0.1, 0.75, 38),
  nogalewa: beside(-0.5, -1.6, 0.9, -0.1, 0.7, 40),
  piers: beside(-1.5, 0.35, 1.2, 0, 0.95, 38),
  cien: beside(3.4, 1.6, 3.4, 0.2, 0.1, 42),
  // jak zbliżenia z filmu: z trybuny na łuku przez murawę na drugi łuk
  film: () => ({ at: [end * 0.2, 7, innerRadius(cfg) + cfg.track.straightWidth + 3], to: [end * 0.98, 0, 6], fov: 30 }),
  // jak szeroki kadr z filmu
  daleko: () => ({ at: [6, 8, innerRadius(cfg) + cfg.track.straightWidth + 4], to: [-16, 0, 4], fov: 62 }),
  krawedz: spot(0.2, 1.6, 1.3, 0.012, -0.4, 50),
  banda: spot(0.2, cfg.track.bendWidth - 4, 1.5, 0.016, cfg.track.bendWidth - 0.6, 55),
  luk: spot(0.12, 5, 2.4, 0.09, 6, 60),
  prosta: spot(0.93, 7, 2.6, 0.06, 6, 60),
  // otoczenie: ostatni łuk, trybuna z bliska, tablice na murawie
  zakret: spot(0.6, 4, 2.6, 0.1, 10, 60),
  trybuna: spot(0.21, cfg.track.bendWidth - 3, 2.2, 0.02, cfg.track.bendWidth + 6, 50),
  glowna: () => ({ at: [end * 0.45, 6, -innerRadius(cfg) - 4], to: [-6, 6.5, innerRadius(cfg) + cfg.track.straightWidth + 14], fov: 42 }),
  tablice: spot(0.14, 2, 2, 0.02, -8, 45),
  start: spot(0.985, 6, 2.2, 0.03, 6, 60),
  gora: () => ({ at: [0, 190, 1], to: [0, 0, 0], fov: 50, near: 20 }),
};

let state: State = createState(cfg, 7, { autopilot: true });
let prev: State = state;
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);

function clouds(on: boolean) {
  scene.traverse((o) => o instanceof THREE.Points && (o.visible = on));
}

/** Przewija bieg do `t` sekund po puszczeniu taśmy, rysując po drodze, żeby powstały koleiny i pył. */
function goTo(t: number) {
  renderer.setSize(160, 90, false); // po drodze nikt nie patrzy, a mały obraz liczy się dużo szybciej
  while (state.time - state.tapeUpAt < t) {
    for (let k = 0; k < 2; k++) {
      prev = structuredClone(state);
      step(state, [], cfg);
    }
    view.draw(prev, state, 1, 2 * DT, 1);
  }
  renderer.setSize(innerWidth, innerHeight);
}

function shoot(name: string, dust = true) {
  clouds(dust);
  view.draw(prev, state, 1, 1e-6, 1);
  const [key, who = '0'] = name.split('_'); // „tyl_2” to ujęcie trzeciego zawodnika
  if (SHOTS[key!]) {
    const { at, to, fov, near = 0.1 } = SHOTS[key!]!(state.bikes[Number(who)]!);
    camera.position.set(...at);
    camera.lookAt(...to);
    camera.fov = fov;
    camera.near = near;
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  const url = document.querySelector('canvas')!.toDataURL('image/jpeg', 0.93);
  clouds(true);
  return url;
}

/** Średni czas klatki z pracą karty (readPixels czeka, aż skończy); mediana z kilku serii. */
function bench(players: number, frames = 40, series = 9) {
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const draw = () => view.draw(prev, state, 1, 1e-6, players);
  for (let i = 0; i < 20; i++) draw();
  sync();
  const times: number[] = [];
  for (let s = 0; s < series; s++) {
    const t = performance.now();
    for (let i = 0; i < frames; i++) draw();
    sync();
    times.push((performance.now() - t) / frames);
  }
  renderer.info.autoReset = false;
  renderer.info.reset();
  draw();
  const { calls, triangles } = renderer.info.render;
  renderer.info.autoReset = true;
  return { ms: +times.sort((a, b) => a - b)[series >> 1]!.toFixed(2), min: +times[0]!.toFixed(2), calls, triangles, textures: renderer.info.memory.textures };
}

/** Sama nawierzchnia na całym ekranie: koszt shadera, który na telefonie widać najbardziej. */
function fill(frames = 150, series = 7) {
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
    if (!m || !o.visible || (m.type === 'MeshLambertMaterial' && m.map && Object.hasOwn(m, 'onBeforeCompile'))) return;
    o.visible = false;
    hidden.push(o);
  });
  const p = pointOnTrack(cfg, 0.25, 9);
  camera.position.set(p.x, 3, -p.y);
  camera.lookAt(p.x, 0, -p.y - 0.1);
  camera.fov = 60;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  for (let i = 0; i < 20; i++) renderer.render(scene, camera);
  sync();
  const times: number[] = [];
  for (let s = 0; s < series; s++) {
    const t = performance.now();
    for (let i = 0; i < frames; i++) renderer.render(scene, camera);
    sync();
    times.push((performance.now() - t) / frames);
  }
  for (const o of hidden) o.visible = true;
  return +times.sort((a, b) => a - b)[series >> 1]!.toFixed(3);
}

/** Ile trwa zbudowanie toru od nowa (malowanie tekstur). */
function build(times = 5) {
  const out: number[] = [];
  for (let i = 0; i < times; i++) {
    const t = performance.now();
    view.rebuildTrack();
    out.push(performance.now() - t);
  }
  return +out.sort((a, b) => a - b)[times >> 1]!.toFixed(0);
}

Object.assign(window, { ujecia: { goTo, shoot, bench, fill, build } });
