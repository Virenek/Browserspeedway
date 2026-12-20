import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Config } from '../sim/config';
import { rad, wrapAngle } from '../sim/math';
import type { Bike, State } from '../sim/types';
import { RIDERS } from '../ui/riders';
import { createBikeModel, type BikeModel } from './bikeModel';
import { createDust } from './dust';
import { buildTrack } from './trackMesh';

/** Tylko czyta stan symulacji i interpoluje między dwoma krokami. */
export function createView(cfg: Config) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8fb4d6);
  scene.fog = new THREE.Fog(0x8fb4d6, 120, 320);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556644, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(30, 50, 20);
  scene.add(sun);

  // tylko dla motocykli: scene.environment rozjaśniłoby też tor i zawodników
  const env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

  let track = buildTrack(cfg);
  scene.add(track);
  // taśma startowa: idzie w górę po sygnale z symulacji
  const tape = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.08, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  scene.add(tape);
  // lampa startowa: żółta „czekaj”, zielona po puszczeniu taśmy
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), new THREE.MeshBasicMaterial());
  scene.add(lamp);
  const dust = createDust();
  scene.add(dust.points);
  const models: BikeModel[] = [];

  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 600);
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  let camAngle = 0;
  let stand = false;
  let snap = true;

  return {
    fromStand: () => stand,
    toggleCamera() {
      stand = !stand;
    },
    reset() {
      snap = true;
      dust.clear();
    },
    rebuildTrack() {
      scene.remove(track);
      track.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      track = buildTrack(cfg);
      scene.add(track);
    },
    draw(prev: State, cur: State, alpha: number, dt: number) {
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
        if (i === 0) follow(b, x, y, heading, dt);
      });
      const up = cur.phase === 'racing' || cur.phase === 'finished' ? cur.time - cur.tapeUpAt : 0;
      const inner = cfg.track.radius - 1;
      tape.scale.z = cfg.track.straightWidth;
      tape.position.set(-0.15, 1 + Math.min(3, up * 14), inner + cfg.track.straightWidth / 2);
      tape.visible = up < 1;
      lamp.position.set(-0.15, 5, inner + cfg.track.straightWidth / 2);
      lamp.material.color.set(cur.phase === 'set' ? 0xffb000 : 0x33dd66);
      lamp.visible = cur.phase === 'set' || (up > 0 && up < 2);
      dust.update(dt);
      renderer.render(scene, camera);
    },
  };

  function addModel(i: number) {
    const m = createBikeModel({ ...RIDERS[i % RIDERS.length]!, env });
    scene.add(m.root);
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

  function follow(b: Bike, x: number, y: number, heading: number, dt: number) {
    const speed = Math.hypot(b.vx, b.vy);
    // kamera patrzy za kierunkiem jazdy, nie za osią motocykla, żeby uślizg był widoczny
    const target = speed > 3 && !b.fallen ? Math.atan2(b.vy, b.vx) : heading;
    if (snap) camAngle = heading;
    else if (!b.fallen) camAngle += wrapAngle(target - camAngle) * Math.min(1, 6 * dt);
    snap = false;
    if (stand) {
      camera.position.set(0, 16, cfg.track.radius + cfg.track.straightWidth + 26);
      camera.lookAt(x * 0.7, 0, -y * 0.5);
      return;
    }
    camera.position.set(x - Math.cos(camAngle) * 5.5, 2.8, -(y - Math.sin(camAngle) * 5.5));
    camera.lookAt(x + Math.cos(camAngle) * 4, 0.8, -(y + Math.sin(camAngle) * 4));
  }
}
