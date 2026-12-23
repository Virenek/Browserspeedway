import { describe, expect, it } from 'vitest';
import { createStance, PIVOT, placeBike, updateStance } from '../src/render/stance';
import { defaultConfig } from '../src/sim/config';
import { innerRadius, locate } from '../src/sim/track';

const DT = 1 / 60;
const deg = (v: number) => (v * 180) / Math.PI;
const straight = { lean: 0, slip: 0, turn: 0, throttle: 1, overSlip: 0, fallen: false, vx: 28, vy: 0 };
const bend = { ...straight, lean: 1, slip: -0.65, turn: 0.6, vx: 24 }; // 57° równowagi sił jak w symulacji

function ride(bike: typeof straight, seconds: number, s = createStance(), dt = DT) {
  const frames = [];
  for (let t = 0; t < seconds; t += dt) {
    updateStance(s, bike, dt);
    frames.push({ lean: s.lean.x, hang: s.hang.x, leg: s.leg, gaze: s.gaze.x });
  }
  return { s, frames };
}

describe('sylwetka w czasie jazdy', () => {
  it('w łuku motocykl leży tak jak na nagraniach, a tułów mocniej niż on', () => {
    const { s } = ride(bend, 3);
    expect(deg(s.lean.x)).toBeGreaterThan(22);
    expect(deg(s.lean.x)).toBeLessThan(38);
    expect(deg(s.hang.x)).toBeGreaterThan(15);
    expect(s.leg).toBeGreaterThan(0.9);
  });

  it('w głębszym uślizgu leży niżej', () => {
    const shallow = ride({ ...bend, slip: -0.4 }, 3).s.lean.x;
    const deepSlide = ride({ ...bend, slip: -0.8 }, 3).s.lean.x;
    expect(deg(deepSlide - shallow)).toBeGreaterThan(4);
  });

  it('kontra w prawo prostuje motocykl, a nie kładzie go na drugi bok', () => {
    const { s } = ride({ ...straight, lean: -0.9, slip: 0.35, turn: -0.4 }, 2);
    expect(deg(s.lean.x)).toBeGreaterThan(-12);
    expect(s.leg).toBeLessThan(0.05);
  });

  it('noga schodzi, zanim motocykl się położy, i wraca później, niż on wstanie', () => {
    const { s, frames } = ride(bend, 3);
    const half = (key: 'leg' | 'lean') => frames.findIndex((f) => f[key] > frames.at(-1)![key] / 2);
    expect(half('leg')).toBeLessThan(half('lean'));
    const full = s.lean.x;
    const out = ride(straight, 3, s).frames;
    expect(out.findIndex((f) => f.leg < 0.5)).toBeGreaterThan(out.findIndex((f) => f.lean < full / 2) - 3);
    expect(out.at(-1)!.leg).toBeLessThan(0.02);
    expect(Math.abs(deg(out.at(-1)!.lean))).toBeLessThan(1);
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
