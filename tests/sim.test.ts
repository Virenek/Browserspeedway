import { describe, expect, it } from 'vitest';
import { speedOf } from '../src/sim/bike';
import { defaultConfig } from '../src/sim/config';
import { wrapAngle } from '../src/sim/math';
import { createState, DT, standings, step } from '../src/sim/sim';
import { collide } from '../src/sim/collisions';
import { checkLine } from '../src/sim/rules';
import { updateLaps } from '../src/sim/laps';
import { locate, pointOnTrack } from '../src/sim/track';
import type { State } from '../src/sim/types';

const cfg = defaultConfig();

/** Bieg już po pójściu taśmy. */
function racing(c: typeof cfg, seed: number): State {
  const state = createState(c, seed, { opponents: 0 });
  state.phase = 'racing';
  state.tapeUpAt = 0;
  return state;
}

function run(state: State, seconds: number, steer: number | ((s: State) => number)) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const s = typeof steer === 'function' ? steer(state) : steer;
    step(state, [{ throttle: 1, steer: s }], cfg);
  }
  return state.bikes[0]!;
}

/** Długa otwarta przestrzeń: banda nie przeszkadza w pomiarach. */
function openState() {
  const state = racing(cfg, 1);
  const b = state.bikes[0]!;
  b.x = 0;
  b.y = 0;
  b.heading = 0;
  b.vx = 22;
  b.throttle = 1;
  return state;
}
const openCfg = defaultConfig();
openCfg.track.straightWidth = openCfg.track.bendWidth = 10000;
openCfg.drag.infield = 0;
openCfg.fall.grassDepth = 1e9;
openCfg.rules.lineWidth = 1e9;
const runOpen = (state: State, seconds: number, steer: number) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) step(state, [{ throttle: 1, steer }], openCfg);
  return state.bikes[0]!;
};

/**
 * Pilot testowy z dwiema strzałkami: wciska strzałkę, gdy kierunek jazdy
 * odstaje od linii toru. Jeśli on przejedzie, to gracz też może.
 */
function pilot(state: State): number {
  const b = state.bikes[0]!;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < 400; i++) {
    const p = pointOnTrack(cfg, i / 400, 6);
    const d = (p.x - b.x) ** 2 + (p.y - b.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const v = speedOf(b);
  const target = pointOnTrack(cfg, best / 400 + (4 + v * 0.9) / 400, 6);
  const course = v > 1 ? Math.atan2(b.vy, b.vx) : b.heading;
  const error = wrapAngle(Math.atan2(target.y - b.y, target.x - b.x) - course);
  return error > 0.05 ? (Math.abs(b.slip) < 0.75 ? -1 : 0) : error < -0.05 ? 1 : 0;
}

describe('tor', () => {
  it('linia pomiarowa ma ok. 400 m', () => {
    const { straightLength, radius } = cfg.track;
    expect(2 * straightLength + 2 * Math.PI * radius).toBeCloseTo(400, 0);
  });
});

describe('motocykl', () => {
  it('determinizm: te same wejścia dają identyczny stan', () => {
    const a = racing(cfg, 7);
    const b = racing(cfg, 7);
    run(a, 20, pilot);
    run(b, 20, pilot);
    expect(a).toEqual(b);
  });

  it('rozpędza się i bez skrętu jedzie prosto', () => {
    const b = runOpen(openState(), 2, 0);
    expect(b.vx).toBeGreaterThan(24);
    expect(Math.abs(b.y)).toBeLessThan(0.01);
  });

  it('im dłużej trzymana strzałka, tym głębszy uślizg', () => {
    const state = openState();
    const short = Math.abs(runOpen(state, 0.5, -1).slip);
    const long = Math.abs(runOpen(state, 1, -1).slip);
    expect(state.bikes[0]!.heading).not.toBe(0);
    expect(long).toBeGreaterThan(short);
  });

  it('po puszczeniu prostuje się', () => {
    const state = openState();
    runOpen(state, 1.5, -1);
    const b = runOpen(state, 1.5, 0);
    expect(Math.abs(b.slip)).toBeLessThan(0.05);
    expect(b.fallen).toBe(false);
  });

  it('strzałka w prawo skręca w prawo i prostuje szybciej niż puszczenie', () => {
    expect(runOpen(openState(), 1, 1).vy).toBeLessThan(0);
    const released = openState();
    const countered = openState();
    runOpen(released, 1, -1);
    runOpen(countered, 1, -1);
    expect(runOpen(countered, 0.15, 1).turn).toBeLessThan(runOpen(released, 0.15, 0).turn);
  });

  it('trzymany bez końca skręt kończy się upadkiem', () => {
    expect(runOpen(openState(), 10, -1).fallen).toBe(true);
  });

  it('szybki wjazd w trawę kończy się upadkiem', () => {
    const state = racing(cfg, 1);
    const b = state.bikes[0]!;
    b.y += 10; // głęboko za krawężnik
    b.vx = 20;
    step(state, [{ throttle: 1, steer: 0 }], cfg);
    expect(b.fallen).toBe(true);
  });

  it('bez skrętu uderza w bandę na końcu prostej', () => {
    const b = run(racing(cfg, 1), 8, 0);
    const loc = locate(cfg, b.x, b.y);
    expect(loc.offset).toBeLessThanOrEqual(loc.width);
    expect(b.fallen).toBe(true);
  });

  it('strzałkami da się przejechać 4 okrążenia', () => {
    const state = racing(cfg, 1);
    let travelled = 0;
    let prev = -Math.PI / 2;
    let top = 0;
    let min = Infinity;
    let maxOff = 0;
    let minOff = Infinity;
    while (state.phase === 'racing' && state.time < 120) {
      const b = run(state, DT, pilot);
      const a = Math.atan2(b.y, b.x);
      travelled += wrapAngle(a - prev);
      prev = a;
      top = Math.max(top, speedOf(b));
      if (state.time > 5) {
        min = Math.min(min, speedOf(b));
        const o = locate(cfg, b.x, b.y).offset;
        maxOff = Math.max(maxOff, o);
        minOff = Math.min(minOff, o);
      }
    }
    console.log(
      `4 okr.: ${state.time.toFixed(1)} s, v ${(min * 3.6).toFixed(0)}–${(top * 3.6).toFixed(0)} km/h, ` +
        `od krawężnika ${minOff.toFixed(1)}–${maxOff.toFixed(1)} m, upadek: ${state.bikes[0]!.fallen}`,
    );
    expect(state.bikes[0]!.fallen).toBe(false);
    expect(state.bikes[0]!.lapTimes).toHaveLength(4);
    expect(state.bikes[0]!.finishTime).toBeCloseTo(state.time, 5);
    expect(state.time).toBeGreaterThan(62);
    expect(state.time).toBeLessThan(78);
  });
});

describe('start', () => {
  const wait = (state: State, seconds: number, throttle = 0) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) step(state, [{ throttle, steer: 0 }], cfg);
  };

  it('taśma idzie w górę po czasie zależnym od ziarna', () => {
    const times = [1, 2, 3, 4].map((seed) => createState(cfg, seed).tapeUpAt);
    expect(createState(cfg, 1).tapeUpAt).toBe(times[0]);
    expect(new Set(times).size).toBe(4);
    for (const t of times) {
      expect(t).toBeGreaterThanOrEqual(3);
      expect(t).toBeLessThanOrEqual(5.5);
    }
  });

  it('gaz przed taśmą to falstart i nikt nie rusza', () => {
    const state = createState(cfg, 1);
    const x = state.bikes[0]!.x;
    wait(state, 2.5);
    wait(state, 3, 1);
    expect(state.phase).toBe('falseStart');
    expect(state.offender).toBe(0);
    expect(state.bikes[0]!.x).toBe(x);
  });

  it('po taśmie motocykl rusza', () => {
    const state = createState(cfg, 1);
    wait(state, state.tapeUpAt + 0.1);
    expect(state.phase).toBe('racing');
    wait(state, 1, 1);
    expect(state.bikes[0]!.vx).toBeGreaterThan(5);
  });
});

describe('okrążenia', () => {
  /** Przenosi motocykl przez punkt kontrolny w zadanej odległości od krawężnika. */
  const pass = (state: State, gate: number, offset: number) => {
    const b = state.bikes[0]!;
    const before = pointOnTrack(cfg, gate / 4 - 0.002, offset);
    Object.assign(b, pointOnTrack(cfg, gate / 4 + 0.002, offset));
    updateLaps(b, before, 10, cfg);
    return b;
  };

  it('liczy okrążenie po przejściu wszystkich punktów po kolei', () => {
    const state = racing(cfg, 1);
    for (const gate of [1, 2, 3, 0]) pass(state, gate, 4);
    expect(state.bikes[0]!.lapTimes).toEqual([10]);
  });

  it('pominięcie punktu nie daje okrążenia', () => {
    const state = racing(cfg, 1);
    for (const gate of [1, 3, 0]) pass(state, gate, 4);
    expect(state.bikes[0]!.lapTimes).toHaveLength(0);
  });

  it('ścięcie przez murawę nie zalicza punktu', () => {
    const state = racing(cfg, 1);
    expect(pass(state, 1, -10).nextGate).toBe(1);
  });
});

describe('rywale', { timeout: 120000 }, () => {
  const heat = (seed: number) => {
    const state = createState(cfg, seed, { autopilot: true });
    while (state.phase !== 'finished' && state.time < 130) step(state, [], cfg);
    return state;
  };

  it('cały bieg czterech zawodników jest deterministyczny', () => {
    expect(heat(3)).toEqual(heat(3));
  });

  it('większość kończy bieg, a kolejność zgadza się z czasami', () => {
    let finished = 0;
    for (const seed of [1, 2, 3, 4]) {
      const state = heat(seed);
      const times = standings(state)
        .map((i) => state.bikes[i]!.finishTime)
        .filter((t): t is number => t !== null);
      finished += times.length;
      expect(times).toEqual([...times].sort((a, b) => a - b));
    }
    expect(finished).toBeGreaterThanOrEqual(12);
  });

  /** Dwa motocykle jeden za drugim, tylny najeżdża z podaną prędkością. */
  const pair = (speed: number, gapX = 1.9, gapY = 0) => {
    const state = createState(cfg, 1);
    const [a, b] = [state.bikes[0]!, state.bikes[1]!];
    Object.assign(a, { x: 0, y: 0, vx: 10 + speed, vy: 0, heading: 0, distance: 0 });
    Object.assign(b, { x: gapX, y: gapY, vx: 10, vy: 0, heading: 0, distance: 1 });
    collide([a, b], cfg);
    return [a, b] as const;
  };

  it('lekkie otarcie rozsuwa bez skutków', () => {
    const [a, b] = pair(0.8);
    expect(b.x - a.x).toBeCloseTo(2 * (cfg.collision.halfLength + cfg.collision.radius), 5);
    expect(a.wobble + b.wobble).toBe(0);
  });

  it('mocniejszy kontakt chwieje oboma, ale nie wywraca', () => {
    const [a, b] = pair(3.5);
    expect(a.wobble).toBeGreaterThan(0);
    expect(b.wobble).toBeGreaterThan(0);
    expect(a.fallen || b.fallen).toBe(false);
  });

  it('bardzo mocne najechanie wywraca tylnego', () => {
    const [rear, front] = pair(9);
    expect(rear.fallen).toBe(true);
    expect(front.fallen).toBe(false);
  });

  it('jadący obok w odstępie 1 m się nie dotykają', () => {
    const [a, b] = pair(3, 0, 1);
    expect([a.y, b.y]).toEqual([0, 1]);
  });

  it('ta sama obsada daje te same pola przy innym czasie taśmy', () => {
    const at = (seed: number) => createState(cfg, seed, { lineup: 5 });
    expect(at(1).bikes.map((b) => [b.x, b.y])).toEqual(at(2).bikes.map((b) => [b.x, b.y]));
    expect(at(1).tapeUpAt).not.toBe(at(2).tapeUpAt);
  });
});

describe('banda', () => {
  /** Motocykl tuż przy bandzie na prostej, z prędkością `into` w jej stronę. */
  const hit = (into: number, steps = 1, throttle = 0) => {
    const state = racing(cfg, 1);
    const b = state.bikes[0]!;
    const { radius, straightWidth } = { ...cfg.track, radius: cfg.track.radius };
    Object.assign(b, { x: 0, y: -(radius - 1 + straightWidth - 0.505), vx: 20, vy: -into, heading: Math.atan2(-into, 20), throttle: 1 });
    b.throttle = throttle;
    for (let i = 0; i < steps; i++) step(state, [{ throttle, steer: 0 }], cfg);
    return b;
  };

  it('dotknięcie tylko lekko zwalnia', () => {
    const b = hit(1.2);
    expect(b.scrape).toBeGreaterThan(0);
    expect(b.wobble).toBe(0);
    expect(speedOf(b)).toBeGreaterThan(19.8);
  });

  it('na pełnym gazie nawet lekki kontakt zwalnia, zamiast dać się przyspieszyć', () => {
    for (const into of [1.2, 2.5]) expect(speedOf(hit(into, 36, 1))).toBeLessThan(Math.hypot(20, into));
  });

  it('kto dociska się do bandy, zwalnia, ale nie staje', () => {
    const state = racing(cfg, 1);
    const b = state.bikes[0]!;
    Object.assign(b, { x: -40, y: -(cfg.track.radius - 1 + cfg.track.straightWidth - 1.5), vx: 25, vy: 0, heading: 0, throttle: 1 });
    let touched = 0;
    let before = 0;
    // w prawo aż do kontaktu, potem jeszcze 0,75 s jazdy przy bandzie
    for (let i = 0; i < 240 && touched < 90; i++) {
      if (!touched) before = speedOf(b);
      step(state, [{ throttle: 1, steer: touched ? 0 : 1 }], cfg);
      if (b.scrape > 0) touched++;
    }
    expect(touched).toBe(90);
    expect(speedOf(b)).toBeLessThan(before);
    expect(speedOf(b)).toBeGreaterThan(0.7 * before);
  });

  it('im mocniejsze uderzenie, tym większa strata prędkości', () => {
    const soft = hit(3, 72);
    const hard = hit(6.5, 72);
    expect(soft.wobble).toBeGreaterThan(0);
    expect(hard.fallen).toBe(false);
    expect(speedOf(hard)).toBeLessThan(speedOf(soft));
    expect(speedOf(soft)).toBeLessThan(speedOf(hit(1.2, 72)));
  });

  it('bardzo mocne uderzenie wywraca', () => {
    expect(hit(10).fallen).toBe(true);
  });
});

describe('wewnętrzna linia', () => {
  /** Motocykl na dolnej prostej, `offset` m od krawężnika (ujemny = za nim). */
  const at = (offset: number, change: object = {}) => {
    const state = racing(cfg, 1);
    const b = state.bikes[0]!;
    Object.assign(b, { x: 0, y: -(cfg.track.radius - 1 + offset), heading: 0 }, change);
    checkLine(b, state.bikes, cfg);
    return b.excluded;
  };

  it('oba koła za linią to wykluczenie', () => {
    expect(at(-0.6)).toBe(true);
  });

  it('jedno koło za linią jeszcze nie', () => {
    expect(at(0, { heading: 0.8 })).toBe(false);
  });

  it('wypchnięty przez rywala nie jest wykluczany', () => {
    expect(at(-0.6, { pushed: 0.5 })).toBe(false);
  });
});

describe('split screen', () => {
  const cfg = defaultConfig();

  it('dwóch pierwszych to gracze, reszta to rywale', () => {
    const state = createState(cfg, 1, { players: 2 });
    expect(state.drivers.map((d) => d === null)).toEqual([true, true, false, false]);
  });

  it('falstart drugiego gracza wskazuje na niego', () => {
    const state = createState(cfg, 1, { players: 2 });
    step(state, [{ throttle: 0, steer: 0 }, { throttle: 1, steer: 0 }], cfg);
    expect(state.phase).toBe('falseStart');
    expect(state.offender).toBe(1);
  });
});
