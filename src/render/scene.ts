import * as THREE from 'three';
import type { Config } from '../sim/config';
import { rad, wrapAngle } from '../sim/math';
import { isOut } from '../sim/bike';
import { standings } from '../sim/sim';
import { innerRadius, locate } from '../sim/track';
import type { Bike, State } from '../sim/types';
import { RIDERS, type Look } from '../ui/riders';
import { createBikeModel, disposeBike, type BikeModel } from './bikeModel';
import { createDust } from './dust';
import { createGroundShadows } from './groundShadow';
import type { Point } from './ragdoll';
import { createJolt, updateJolt, type Jolt } from './jolt';
import { createLaunch, updateLaunch, type Launch } from './launch';
import { createLight, createSurroundings } from './light';
import { createRuts } from './ruts';
import { createGovernor, degrade, loadChoice, profileFor, type Choice, type Profile } from './quality';
import { createStance, placeBike, postureOf, updateStance, type Stance } from './stance';
import { createStadiumShade } from './stadiumShade';
import { buildTrack } from './trackMesh';

/** Kamera zza pleców. W split screenie połowa ekranu obcina boki, więc stoi dalej i patrzy szerzej. */
const CHASE = {
  full: { back: 5.5, height: 2.8, fov: 65 },
  split: { back: 7, height: 3.4, fov: 75 },
};

/** Widoki przełączane na telefonie: zwykły, dalej, bliżej. W split screenie zawsze jest CHASE.split. */
const WIDOKI = [CHASE.full, { back: 8, height: 4.2, fov: 65 }, { back: 4, height: 2.1, fov: 65 }];
const WIDOK_KEY = 'zuzel.widok';
const KEEP = 8; // motocykli w pamięci: ten bieg i poprzedni; w zawodach byłoby ich kilkadziesiąt

/** Tylko czyta stan symulacji i interpoluje między dwoma krokami. */
export function createView(cfg: Config) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  let choice = loadChoice();
  let profile = profileFor(choice);
  const governor = createGovernor();
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const light = createLight(renderer, scene);

  // tylko dla motocykli: scene.environment rozjaśniłoby też tor i zawodników
  const env = createSurroundings(renderer);

  const stadiumShade = createStadiumShade(renderer);
  let track = buildTrack(cfg, profile, renderer, stadiumShade);
  scene.add(track.group);
  let dust = createDust(profile.clods, profile.puffs);
  scene.add(dust.group);
  const ruts = createRuts();
  scene.add(ruts.mesh);
  const ground = createGroundShadows(stadiumShade); // zamiast mapy cieni na niskiej jakości
  scene.add(ground.mesh);
  // obsada biegu; raz zbudowany motocykl czeka na kolejne biegi, najdawniej użyte są zwalniane
  let cast = RIDERS;
  const built = new Map<string, BikeModel>();
  const models: BikeModel[] = [];
  const jolts: Jolt[] = [];
  const launches: Launch[] = [];
  const stances: Stance[] = [];

  apply(profile);

  // po jednej kamerze na gracza
  const views = [0, 1].map(() => ({ camera: new THREE.PerspectiveCamera(65, 1, 0.1, 900), angle: 0, snap: true }));
  const resize = () => renderer.setSize(innerWidth, innerHeight);
  addEventListener('resize', resize);
  resize();

  // tylko dla zrzutów i pomiarów w trybie deweloperskim
  let pinned: { at: [number, number, number]; to: [number, number, number] } | null = null;
  let lastDraw: [State, State, number] | null = null;

  // widz po upadku: 0 = z trybuny przy prostej startowej, 1 = 10 m przed prowadzącym
  let watching = false;
  let seat = 0;
  const gaze = new THREE.Vector3();

  let widok = 0;
  try {
    widok = Number(localStorage.getItem(WIDOK_KEY)) % WIDOKI.length || 0;
  } catch {
    /* brak pamięci */
  }

  /** Następna klatka dobierze motocykle od nowa: do innej obsady albo do jakości, która w biegu spadła. */
  function recast() {
    models.length = 0;
    for (const m of built.values()) m.root.visible = false;
  }

  const api = {
    debug: {
      renderer,
      scene,
      profile: () => profile,
      pin(at: [number, number, number] | null, to: [number, number, number] = [0, 0, 0]) {
        pinned = at && { at, to };
      },
      redraw(players: number) {
        if (lastDraw) api.draw(lastDraw[0], lastDraw[1], 1, 1 / 60, players);
      },
    },
    setCast(next: Look[]) {
      cast = next;
      recast();
    },
    /** Dla dźwięku: gdzie stoją kamery i w którą stronę patrzą. */
    listeners(players: number) {
      return views.slice(0, players).map(({ camera }) => {
        const dir = camera.getWorldDirection(new THREE.Vector3());
        return { x: camera.position.x, y: -camera.position.z, heading: Math.atan2(-dir.z, dir.x) };
      });
    },
    /** Wybór z menu; przebudowuje stadion, bo liczba drzew i kibiców zależy od poziomu. */
    setQuality(next: Choice) {
      choice = next;
      apply(profileFor(next));
      governor.reset();
      recast();
      api.rebuildTrack();
    },
    /** Kamera widza: po własnym upadku online śledzi jadących. */
    watch(on: boolean) {
      if (watching === on) return;
      watching = on;
      views[0]!.snap = true;
    },
    watching: () => watching,
    nextCamera() {
      if (watching) {
        seat = 1 - seat;
        views[0]!.snap = true;
        return;
      }
      widok = (widok + 1) % WIDOKI.length;
      try {
        localStorage.setItem(WIDOK_KEY, String(widok));
      } catch {
        /* brak pamięci */
      }
    },
    reset() {
      watching = false;
      recast();
      for (const v of views) v.snap = true;
      jolts.length = 0;
      launches.length = 0;
      stances.length = 0;
      dust.clear();
      ruts.clear();
    },
    rebuildTrack() {
      scene.remove(track.group);
      track.dispose();
      track = buildTrack(cfg, profile, renderer, stadiumShade);
      scene.add(track.group);
    },
    /** `players`: 1 = cały ekran, 2 = lewa i prawa połowa. */
    draw(prev: State, cur: State, alpha: number, dt: number, players: number) {
      lastDraw = [prev, cur, alpha];
      // tylko w trakcie biegu: w menu i tak nic nie goni
      if (choice === 'auto' && cur.phase === 'racing' && !document.hidden && governor.frame(dt)) {
        const next = degrade(profile);
        if (next) apply(next);
      }
      // pierwszy z jadących; gdy wszyscy skończyli, zwycięzca
      const order = watching ? standings(cur) : [];
      const leader = order.find((i) => !isOut(cur.bikes[i]!) && cur.bikes[i]!.finishTime === null) ?? order[0];
      // kto nie jedzie w powtórce, w podzielonym ekranie ogląda drugiego gracza
      const followed = views.map((_, v) => (cur.bikes[v]?.absent ? Math.max(0, cur.bikes.findIndex((b) => !b.absent)) : v));
      cur.bikes.forEach((b, i) => {
        const model = (models[i] ??= addModel(i));
        model.root.visible = !b.absent;
        if (b.absent) return;
        const p = prev.bikes[i] ?? b;
        const x = p.x + (b.x - p.x) * alpha;
        const y = p.y + (b.y - p.y) * alpha;
        const jolt = (jolts[i] ??= createJolt());
        const fresh = b.wobble > p.wobble;
        updateJolt(jolt, b, cur.bikes, cfg.collision.wobbleKick, dt);
        // przy nowym kontakcie nie interpolujemy kierunku: szarpnięcie osi wygładza jolt.yaw
        const heading = fresh ? b.heading + jolt.yaw : p.heading + wrapAngle(b.heading - p.heading) * alpha + jolt.yaw;
        shade(model);
        model.contact.visible = !b.fallen;
        const stance = (stances[i] ??= createStance(cast[i % cast.length]!.name));
        updateStance(stance, b, dt);
        const { x: bx, y: by } = placeBike(stance, x, y, heading, cfg);
        model.root.position.set(bx, 0, -by);
        model.root.rotation.y = heading;
        model.lean.rotation.x = jolt.roll.x - stance.lean.x;
        model.lean.position.y = b.fallen ? 0.22 * Math.min(1, Math.abs(stance.lean.x) / rad(85)) : 0;
        const launch = (launches[i] ??= createLaunch());
        updateLaunch(launch, cur.phase, b, dt);
        model.wheelie(launch.pitch + stance.pitch.x);
        // kierownica patrzy tak, jak przednie koło naprawdę ciągnie: na wejściu w łuk, potem w kontrę
        const bars = b.slip + stance.bars.x * rad(cfg.wheels.frontPeakDeg);
        model.front.rotation.y = b.fallen ? 0 : Math.max(-0.9, Math.min(0.9, bars - jolt.yaw + jolt.steer.x + stance.shiver));
        const turned = b.fallen ? 0 : (Math.hypot(b.vx, b.vy) * dt) / model.wheelRadius;
        for (const w of model.wheels) w.rotation.z -= turned;
        // p to stan sprzed upadku, więc ma jeszcze prędkość, z jaką zawodnik wylatuje
        if (b.fallen) model.crash(dt, p.vx, -p.vy, fence);
        else
          model.pose({
            ...postureOf(stance),
            sway: jolt.sway.x, roll: jolt.roll.x, crouch: launch.crouch, legs: launch.legs,
          });
        spray(b, bx, by, heading, dt);
        ruts.track(i, b.fallen ? null : bx - Math.cos(heading) * 0.8, b.fallen ? 0 : -(by - Math.sin(heading) * 0.8), b.slip);
        // przy bandzie podnosi się kurz, także przy samym dotknięciu
        if (b.scrape > 0 && !b.fallen) dust.cloud(x, -y, 0, 0, 1.2, dt);
        if (watching && i === leader) spectate(views[0]!, b, x, y, dt);
        if (watching) return;
        views.slice(0, players).forEach((v, k) => {
          if (followed[k] === i) follow(v, b, x, y, heading, dt, players > 1 ? CHASE.split : WIDOKI[widok]!);
        });
      });
      track.update(cur, dt, cur.bikes.map((_, i) => cast[i % cast.length]!.color));
      dust.update(dt);
      ruts.flush();
      if (!profile.shadows) ground.update(renderer, models, watching ? [leader ?? 0] : players > 1 ? [0, 1] : [0]);
      const width = innerWidth / players;
      renderer.setScissorTest(players > 1);
      views.slice(0, players).forEach(({ camera }, i) => {
        renderer.setViewport(i * width, 0, width, innerHeight);
        renderer.setScissor(i * width, 0, width, innerHeight);
        camera.aspect = width / innerHeight;
        if (!watching) camera.fov = (players > 1 ? CHASE.split : CHASE.full).fov;
        camera.updateProjectionMatrix();
        if (pinned) {
          camera.position.set(...pinned.at);
          camera.lookAt(...pinned.to);
        }
        // cienie liczone są wokół zawodnika, którego pokazuje ta połowa ekranu
        const own = models[watching ? (leader ?? i) : followed[i]!]!.root.position;
        light.follow(own.x, own.z, camera);
        renderer.render(scene, camera);
      });
    },
  };
  return api;

  function apply(next: Profile) {
    if (next.clods !== profile.clods) {
      scene.remove(dust.group);
      dust.dispose();
      dust = createDust(next.clods, next.puffs);
      scene.add(dust.group);
    }
    profile = next;
    renderer.setPixelRatio(Math.min(devicePixelRatio, profile.pixelRatio));
    renderer.setSize(innerWidth, innerHeight);
    light.apply(profile);
    ground.mesh.visible = !profile.shadows;
  }

  /** Motocykl z zawodnikiem rzuca cień. Modele doczytują się później, więc sprawdzamy co klatkę. */
  function shade(model: BikeModel) {
    // motocykl i zawodnik to osobne pliki, w dowolnej kolejności
    const loaded = (model.wheels.length ? 1 : 0) + (model.hips() ? 2 : 0);
    if (loaded === (model.lean.userData.shaded ?? 0)) return;
    model.lean.userData.shaded = loaded;
    model.lean.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
  }

  function addModel(i: number) {
    const look = cast[i % cast.length]!;
    // kevlar w kluczu: gracz może go zmienić na swoim koncie
    const key = `${look.name} ${look.color} ${Object.values(look.suit).join(' ')} ${profile.paintScale}`;
    let m = built.get(key);
    if (!m) {
      m = createBikeModel({ ...look, env, paintScale: profile.paintScale, shade: stadiumShade });
      scene.add(m.root);
    }
    // na końcu kolejki, więc zawodnicy z tego biegu są bezpieczni
    built.delete(key);
    built.set(key, m);
    for (const [old, model] of built) {
      if (built.size <= KEEP) break;
      built.delete(old);
      disposeBike(model);
    }
    m.root.visible = true;
    return m;
  }

  function spray(b: Bike, x: number, y: number, heading: number, dt: number) {
    const speed = Math.hypot(b.vx, b.vy);
    // leżący motocykl sunie i wzbija tuman
    if (b.fallen) return speed > 1 ? dust.cloud(x, -y, b.vx * 0.3, -b.vy * 0.3, speed / 6, dt) : undefined;
    const strength = Math.min(1.5, b.throttle * (Math.abs(b.slip) * 2.2 + (speed < 8 ? 0.7 : 0.4)));
    if (strength < 0.08) return;
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    dust.roost(x - fx * 0.8, -(y - fy * 0.8), -fx, fy, b.vx, -b.vy, strength, dt);
  }

  /** Banda dla leżącego zawodnika; symulacja ma y na północ, scena z na południe. */
  function fence(p: Point, radius: number) {
    const loc = locate(cfg, p.x, -p.z);
    const over = loc.offset + radius - loc.width;
    return over > 0 ? { nx: loc.nx, nz: -loc.ny, over } : null;
  }

  function spectate(view: (typeof views)[number], b: Bike, x: number, y: number, dt: number) {
    const { camera } = view;
    const smooth = view.snap ? 1 : Math.min(1, 4 * dt);
    if (Math.hypot(b.vx, b.vy) > 3) {
      const target = Math.atan2(b.vy, b.vx);
      view.angle = view.snap ? target : view.angle + wrapAngle(target - view.angle) * smooth;
    }
    view.snap = false;
    gaze.lerp(new THREE.Vector3(x, 0.8, -y), seat ? 1 : smooth);
    if (seat) {
      camera.position.set(x + Math.cos(view.angle) * 10, 2.2, -(y + Math.sin(view.angle) * 10));
      camera.fov = 50;
    } else {
      // tuż za bandą i nisko: wyżej albo dalej dachy trybun w Rybniku i Wrocławiu zasłaniają tor
      camera.position.set(8, 8, innerRadius(cfg) + cfg.track.straightWidth + 3);
      // druga strona toru jest daleko: zbliżenie tym mocniejsze, im dalej jedzie prowadzący
      camera.fov = Math.max(16, Math.min(55, (2 * Math.atan(9 / camera.position.distanceTo(gaze)) * 180) / Math.PI));
    }
    camera.lookAt(gaze);
  }

  function follow(view: (typeof views)[number], b: Bike, x: number, y: number, heading: number, dt: number, chase: typeof CHASE.full) {
    const { camera } = view;
    const speed = Math.hypot(b.vx, b.vy);
    // kamera patrzy za kierunkiem jazdy, nie za osią motocykla, żeby uślizg był widoczny
    const target = speed > 3 && !b.fallen ? Math.atan2(b.vy, b.vx) : heading;
    if (view.snap) view.angle = heading;
    else if (!b.fallen) view.angle += wrapAngle(target - view.angle) * Math.min(1, 6 * dt);
    view.snap = false;
    camera.position.set(x - Math.cos(view.angle) * chase.back, chase.height, -(y - Math.sin(view.angle) * chase.back));
    camera.lookAt(x + Math.cos(view.angle) * 4, 0.8, -(y + Math.sin(view.angle) * 4));
  }
}
