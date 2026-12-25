import { describe, expect, it } from 'vitest';
import { createStance, PIVOT, placeBike, updateStance } from '../src/render/stance';
import { createBike, stepBike } from '../src/sim/bike';
import { defaultConfig } from '../src/sim/config';
import { innerRadius, locate } from '../src/sim/track';

const DT = 1 / 60;
const deg = (v: number) => (v * 180) / Math.PI;
const straight = { lean: 0, slip: 0, turn: 0, tilt: 0, front: 0, throttle: 1, overSlip: 0, fallen: false, vx: 28, vy: 0 };
const bend = { ...straight, lean: 1, slip: -0.65, turn: 0.6, tilt: 0.6, vx: 24 }; // ok. 57° równowagi sił, zbliżone do symulacji

function ride(bike: typeof straight, seconds: number, s = createStance(), dt = DT) {
  const frames = [];
  for (let t = 0; t < seconds; t += dt) {
    updateStance(s, bike, dt);
    frames.push({ lean: s.lean.x, hang: s.hang.x, leg: s.leg, gaze: s.gaze.x });
  }
  return { s, frames };
}

/** Prawdziwa jazda z symulacji na otwartej przestrzeni, na pełnym gazie od 83 km/h; kąty w stopniach. */
function drive(steer: (t: number) => number, seconds: number) {
  const cfg = defaultConfig();
  cfg.track.straightWidth = cfg.track.bendWidth = 1e4;
  cfg.drag.infield = 0;
  cfg.fall.grassDepth = 1e9;
  const b = createBike(0, 0, 0);
  Object.assign(b, { vx: 23, throttle: 1 });
  const s = createStance();
  const frames = [];
  for (let k = 0; k < seconds * 120; k++) {
    stepBike(b, { throttle: 1, steer: steer(k / 120) }, cfg, 1 / 120);
    if (k % 2 === 0) continue;
    updateStance(s, b, DT);
    const bars = deg(b.slip) + s.bars.x * cfg.wheels.frontPeakDeg;
    frames.push({ t: (k + 1) / 120, lean: deg(s.lean.x), slip: -deg(b.slip), leg: s.leg, bars });
  }
  return frames;
}
/** Stukanie w lewo: `on` sekund wciśnięcia co `every` sekund. */
const tapping = (on: number, every: number) => (t: number) => (t % every < on ? -1 : 0);

describe('sylwetka w czasie jazdy', () => {
  it('w łuku motocykl leży tak jak na nagraniach, a tułów mocniej niż on', () => {
    const { s } = ride(bend, 3);
    expect(deg(s.lean.x)).toBeGreaterThan(22);
    expect(deg(s.lean.x)).toBeLessThan(38);
    expect(deg(s.hang.x)).toBeGreaterThan(15);
    expect(s.leg).toBeGreaterThan(0.9);
  });

  it('w głębszym uślizgu leży niżej', () => {
    const shallow = drive(tapping(0.17, 0.33), 3).at(-1)!;
    const deepSlide = drive(() => -1, 3).at(-1)!;
    expect(deepSlide.slip).toBeGreaterThan(shallow.slip + 10);
    expect(deepSlide.lean).toBeGreaterThan(shallow.lean + 4);
  });

  it('w prawo motocykl skręca głównie pochyleniem, a noga zostaje na podnóżku', () => {
    const { lean, slip, leg } = drive(() => 1, 1.2).at(-1)!;
    expect(lean).toBeLessThan(-15);
    expect(lean).toBeGreaterThan(-32);
    expect(Math.abs(slip)).toBeLessThan(Math.abs(lean) - 5);
    expect(leg).toBeLessThan(0.05);
  });

  it('w obie strony najpierw się kładzie, a dopiero potem ucieka mu tył', () => {
    for (const side of [-1, 1]) {
      const { lean, slip } = drive(() => side, 0.3).at(-1)!;
      expect(Math.abs(lean)).toBeGreaterThan(5);
      expect(Math.abs(slip)).toBeLessThan(Math.abs(lean) - 2);
    }
  });

  it('stukanie w strzałkę nim nie buja, ale nadal skręca', () => {
    const once = drive((t) => (t < 0.1 ? -1 : 0), 1).map((f) => f.lean);
    expect(Math.max(...once)).toBeGreaterThan(1.5);
    expect(Math.max(...once)).toBeLessThan(5);
    const late = drive(tapping(0.12, 0.3), 3).filter((f) => f.t > 1.5).map((f) => f.lean);
    expect(Math.max(...late) - Math.min(...late)).toBeLessThan(2);
  });

  it('stukanie nie buja nim także w łuku', () => {
    const tap = tapping(0.2, 0.4);
    const late = drive((t) => (t < 0.8 ? -1 : tap(t)), 5).filter((f) => f.t > 3).map((f) => f.lean);
    expect(Math.min(...late)).toBeGreaterThan(15);
    expect(Math.max(...late) - Math.min(...late)).toBeLessThan(4.5);
  });

  it('stukanie nie szarpie kierownicą', () => {
    const bars = drive(tapping(0.12, 0.3), 3).map((f) => f.bars);
    const speed = bars.slice(1).map((v, i) => Math.abs(v - bars[i]) / DT);
    expect(Math.max(...speed)).toBeLessThan(50); // stopni na sekundę
  });

  it('noga schodzi, zanim motocykl się położy, i wraca później, niż on wstanie', () => {
    const frames = drive((t) => (t < 1.5 ? -1 : 0), 4.5);
    const full = frames.filter((f) => f.t <= 1.5).at(-1)!;
    const half = (key: 'leg' | 'lean') => frames.findIndex((f) => f[key] > full[key] / 2);
    expect(half('leg')).toBeLessThan(half('lean'));
    const out = frames.filter((f) => f.t > 1.5);
    expect(out.findIndex((f) => f.leg < 0.5)).toBeGreaterThan(out.findIndex((f) => f.lean < full.lean / 2) - 3);
    expect(out.at(-1)!.leg).toBeLessThan(0.02);
    expect(Math.abs(out.at(-1)!.lean)).toBeLessThan(1);
  });

  it('przy upadku motocykl kładzie się płynnie', () => {
    const { s } = ride(bend, 2);
    let last = s.lean.x;
    let jump = 0;
    for (const f of ride({ ...bend, fallen: true }, 1.5, s).frames) {
      jump = Math.max(jump, Math.abs(f.lean - last));
      last = f.lean;
    }
    expect(deg(jump)).toBeLessThan(10);
    expect(deg(last)).toBeGreaterThan(80);
  });

  it('w uślizgu przód jedzie po torze jazdy, a na zewnątrz wychodzi tył', () => {
    const cfg = defaultConfig();
    const { s } = ride(bend, 3);
    // środek dolnej prostej, kurs na wschód, motocykl obrócony w lewo o kąt uślizgu
    const y = -innerRadius(cfg) - 4;
    const heading = -bend.slip;
    const at = placeBike(s, 0, y, heading, cfg);
    const front = at.y + PIVOT * Math.sin(heading);
    const rear = at.y - 0.65 * Math.sin(heading);
    expect(front).toBeCloseTo(y, 2);
    expect(y - rear).toBeGreaterThan(0.65);
  });

  it('na prostej motocykl jest dokładnie tam, gdzie w fizyce', () => {
    const cfg = defaultConfig();
    const at = placeBike(ride(straight, 2).s, 3, -innerRadius(cfg) - 4, 0, cfg);
    expect(at.x).toBeCloseTo(3, 6);
    expect(at.y).toBeCloseTo(-innerRadius(cfg) - 4, 6);
  });

  it('przy bandzie nie przechodzi przez nią żadnym kołem, także leżąc', () => {
    const cfg = defaultConfig();
    const wall = innerRadius(cfg) + locate(cfg, 0, -innerRadius(cfg) - 1).width;
    const y = -(wall - cfg.fence.radius);
    for (const fallen of [false, true]) {
      const { s } = ride({ ...bend, fallen }, 2, ride(bend, 2).s);
      for (let heading = -3; heading <= 3; heading += 0.25) {
        const at = placeBike(s, 0, y, heading, cfg);
        for (const end of [-1, 1]) {
          const { offset, width } = locate(cfg, at.x + end * Math.cos(heading), at.y + end * Math.sin(heading));
          expect(offset).toBeLessThan(width);
        }
      }
    }
  });

  it('każdy zawodnik ma swój styl, zawsze ten sam', () => {
    expect(createStance('Czerwony').style).toEqual(createStance('Czerwony').style);
    const hangs = ['Czerwony', 'Niebieski', 'Biały', 'Żółty'].map((name) => createStance(name).style.hang);
    expect(Math.max(...hangs) - Math.min(...hangs)).toBeGreaterThan(0.1);
  });

  it('nie rozbiega się, gdy obraz rwie', () => {
    const { s } = ride(bend, 5, createStance(), 0.25);
    expect(deg(s.lean.x)).toBeGreaterThan(22);
    expect(deg(s.lean.x)).toBeLessThan(38);
  });
});
