import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Config } from '../sim/config';
import { rad, wrapAngle } from '../sim/math';
import type { Bike, State } from '../sim/types';
import { RIDERS, type Look } from '../ui/riders';
import { createBikeModel, type BikeModel } from './bikeModel';
import { createDust } from './dust';
import { standCamera } from './stadiums';
import { buildTrack } from './trackMesh';

/** Kamera zza pleców. W split screenie połowa ekranu obcina boki, więc stoi dalej i patrzy szerzej. */
const CHASE = {
  full: { back: 5.5, height: 2.8, fov: 65 },
  split: { back: 7, height: 3.4, fov: 75 },
};

/** Tylko czyta stan symulacji i interpoluje między dwoma krokami. */
export function createView(cfg: Config) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8fb4d6);
  scene.fog = new THREE.Fog(0xb9d0e4, 160, 520);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556644, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(30, 50, 20);
  scene.add(sun);

  // tylko dla motocykli: scene.environment rozjaśniłoby też tor i zawodników
  const env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

  let track = buildTrack(cfg);
  scene.add(track.group);
  const dust = createDust();
  scene.add(dust.points);
  // obsada biegu; raz zbudowany motocykl zostaje na kolejne biegi
  let cast = RIDERS;
  const built = new Map<string, BikeModel>();
  const models: BikeModel[] = [];

  // po jednej kamerze na gracza
  const views = [0, 1].map(() => ({ camera: new THREE.PerspectiveCamera(65, 1, 0.1, 900), angle: 0, snap: true }));
  const resize = () => renderer.setSize(innerWidth, innerHeight);
  addEventListener('resize', resize);
  resize();

  let stand = false;

  return {
    fromStand: () => stand,
    setCast(next: Look[]) {
      cast = next;
      models.length = 0;
      for (const m of built.values()) m.root.visible = false;
    },
    /** Dla dźwięku: gdzie stoją kamery i w którą stronę patrzą. */
    listeners(players: number) {
      return views.slice(0, players).map(({ camera }) => {
        const dir = camera.getWorldDirection(new THREE.Vector3());
        return { x: camera.position.x, y: -camera.position.z, heading: Math.atan2(-dir.z, dir.x) };
      });
    },
    toggleCamera() {
      stand = !stand;
    },
    reset() {
      for (const v of views) v.snap = true;
      dust.clear();
    },
    rebuildTrack() {
      scene.remove(track.group);
      track.dispose();
      track = buildTrack(cfg);
      scene.add(track.group);
    },
    /** `players`: 1 = cały ekran, 2 = lewa i prawa połowa. */
    draw(prev: State, cur: State, alpha: number, dt: number, players: number) {
      cur.bikes.forEach((b, i) => {
        const model = (models[i] ??= addModel(i));
        const p = prev.bikes[i] ?? b;
        const x = p.x + (b.x - p.x) * alpha;
        const y = p.y + (b.y - p.y) * alpha;
        const heading = p.heading + wrapAngle(b.heading - p.heading) * alpha;
        model.root.position.set(x, 0, -y);
        model.root.rotation.y = heading;
        model.lean.rotation.x = b.fallen ? -rad(85) * Math.sign(b.turn || 1) : -b.lean;
        if (!b.fallen && b.wobble > 0) model.lean.rotation.x += Math.sin(b.wobble * 40) * b.wobble * (0.1 + 0.4 * b.shake);
        model.lean.position.y = b.fallen ? 0.22 : 0;
        model.front.rotation.y = b.fallen ? 0 : Math.max(-0.9, Math.min(0.9, b.slip));
        const turned = b.fallen ? 0 : (Math.hypot(b.vx, b.vy) * dt) / model.wheelRadius;
        for (const w of model.wheels) w.rotation.z -= turned;
        model.pose(b.fallen ? 0 : b.lean);
        spray(b, x, y, heading, dt);
        // przy bandzie lecą iskry kurzu, także przy samym dotknięciu
        if (b.scrape > 0 && !b.fallen) dust.emit(x, 0.6, -y, 0, 0, 2);
        if (i < players) follow(views[i]!, b, x, y, heading, dt, players > 1 ? CHASE.split : CHASE.full);
      });
      track.update(cur, dt);
      dust.update(dt);
      const width = innerWidth / players;
      renderer.setScissorTest(players > 1);
      views.slice(0, players).forEach(({ camera }, i) => {
        renderer.setViewport(i * width, 0, width, innerHeight);
        renderer.setScissor(i * width, 0, width, innerHeight);
        camera.aspect = width / innerHeight;
        camera.fov = (players > 1 ? CHASE.split : CHASE.full).fov;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
      });
    },
  };

  function addModel(i: number) {
    const look = cast[i % cast.length]!;
    // kevlar w kluczu: gracz może go zmienić na swoim koncie
    const key = `${look.name} ${look.color} ${Object.values(look.suit).join(' ')}`;
    let m = built.get(key);
    if (!m) {
      m = createBikeModel({ ...look, env });
      built.set(key, m);
      scene.add(m.root);
    }
    m.root.visible = true;
    return m;
  }

  function spray(b: Bike, x: number, y: number, heading: number, dt: number) {
    const speed = Math.hypot(b.vx, b.vy);
    const strength = b.fallen ? 0 : b.throttle * (Math.abs(b.slip) * 2.2 + (speed < 8 ? 0.6 : 0.05));
    const amount = Math.floor(strength * dt * 260 + Math.random());
    if (strength < 0.1) return;
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    dust.emit(x - fx * 0.8, 0.15, -(y - fy * 0.8), -fx, fy, amount);
  }

  function follow(view: (typeof views)[number], b: Bike, x: number, y: number, heading: number, dt: number, chase: typeof CHASE.full) {
    const { camera } = view;
    const speed = Math.hypot(b.vx, b.vy);
    // kamera patrzy za kierunkiem jazdy, nie za osią motocykla, żeby uślizg był widoczny
    const target = speed > 3 && !b.fallen ? Math.atan2(b.vy, b.vx) : heading;
    if (view.snap) view.angle = heading;
    else if (!b.fallen) view.angle += wrapAngle(target - view.angle) * Math.min(1, 6 * dt);
    view.snap = false;
    if (stand) {
      const at = standCamera(cfg);
      camera.position.set(0, at.y, at.z);
      camera.lookAt(x * 0.7, 0, -y * 0.5);
      return;
    }
    camera.position.set(x - Math.cos(view.angle) * chase.back, chase.height, -(y - Math.sin(view.angle) * chase.back));
    camera.lookAt(x + Math.cos(view.angle) * 4, 0.8, -(y + Math.sin(view.angle) * 4));
  }
}
