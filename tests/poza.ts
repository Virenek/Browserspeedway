/**
 * Stanowisko do oglądania sylwetki: bieg botów rysowany prawdziwym widokiem gry, a kamera
 * trzyma się wybranego zawodnika tak, jak na nagraniach z trybun. Tylko do `npm run dev`.
 */
import { createView } from '../src/render/scene';
import { defaultConfig } from '../src/sim/config';
import { createState, DT, step } from '../src/sim/sim';
import { locate } from '../src/sim/track';
import type { State } from '../src/sim/types';

type Cam = [back: number, right: number, height: number, look: number];
const VIEWS: Record<string, Cam> = {
  gra: [5.5, 0, 2.8, 0.8],
  film: [6, 1.2, 2.4, 0.8],
  tyl: [2.9, 0.5, 1.5, 0.65],
  bok: [0.2, 2.9, 1.2, 0.65],
  przod: [-2.8, 1, 1.2, 0.65],
  srodek: [3.2, -2.4, 2.4, 0.5],
  lewy: [0.1, -2.9, 1.1, 0.65],
};

const cfg = defaultConfig();
localStorage.setItem('zuzel.quality', 'high');
const view = createView(cfg);

async function run(rider: number, from: number, to: number, every: number, names: string[], seed = 7, fallAt = Infinity, atFence = false) {
  let state = createState(cfg, seed, { autopilot: true });
  view.reset();
  view.debug.scene.traverse((o) => {
    if ((o as { material?: { type: string } }).material?.type === "ShaderMaterial") o.visible = false; // pył zasłania sylwetkę
  });
  // zawodnik przesunięty pod samą bandę, tylko na obrazie: boty same tak nie jeżdżą
  const toFence = (s: State) => {
    const copy = structuredClone(s);
    const bike = copy.bikes[rider]!;
    const loc = locate(cfg, bike.x, bike.y);
    const out = loc.width - cfg.fence.radius - loc.offset;
    bike.x += loc.nx * out;
    bike.y += loc.ny * out;
    return copy;
  };
  const shots: { t: number; view: string; url: string; info: string }[] = [];
  let next = from;
  while (state.time - state.tapeUpAt < to) {
    let prev: State = state;
    for (let k = 0; k < 2; k++) {
      prev = structuredClone(state);
      step(state, [], cfg);
    }
    const t = state.time - state.tapeUpAt;
    if (t >= fallAt) state.bikes[rider]!.fallen = true;
    const shown = atFence ? [prev, state].map(toFence) : [prev, state];
    const b = shown[1]!.bikes[rider]!;
    const shoot = t >= next;
    if (t < from - 3 && t > 2.5) continue; // daleko przed ujęciem nie ma po co rysować
    view.draw(shown[0]!, shown[1]!, 1, 2 * DT, 1);
    if (!shoot) continue;
    next += every;
    const a = Math.atan2(b.vy, b.vx);
    for (const name of names) {
      const [back, right, height, look] = VIEWS[name]!;
      const x = b.x - Math.cos(a) * back + Math.sin(a) * right;
      const y = b.y - Math.sin(a) * back - Math.cos(a) * right;
      view.debug.pin([x, height, -y], [b.x, look, -b.y]);
      view.draw(shown[0]!, shown[1]!, 1, 1e-6, 1);
      const deg = (v: number) => Math.round((v * 180) / Math.PI);
      const info = `${t.toFixed(1)}s ${Math.round(Math.hypot(b.vx, b.vy) * 3.6)}km/h uśl ${deg(b.slip)} poch ${deg(b.lean)} gaz ${b.throttle.toFixed(1)}`;
      shots.push({ t, view: name, url: document.querySelector('canvas')!.toDataURL('image/jpeg', 0.9), info });
    }
    view.debug.pin(null);
  }
  return shots;
}

/** Przebieg jazdy jednego zawodnika: kiedy jest prosta, wejście, środek i wyjście. */
function trace(rider: number, to: number, seed = 7) {
  const state = createState(cfg, seed, { autopilot: true });
  const rows: number[][] = [];
  while (state.time - state.tapeUpAt < to) {
    step(state, [], cfg);
    if (state.step % 24) continue;
    const b = state.bikes[rider]!;
    rows.push([state.time - state.tapeUpAt, Math.hypot(b.vx, b.vy), b.turn, b.slip, b.lean, b.throttle, b.yawRate, b.fallen ? 1 : 0].map((v) => +v.toFixed(2)));
  }
  return rows;
}

Object.assign(window, { poza: { run, trace } });
