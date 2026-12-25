import { createDriver, driverInput } from './ai/driver';
import { createBike, isOut, stepBike } from './bike';
import { collide } from './collisions';
import type { Config } from './config';
import { updateLaps } from './laps';
import { remember, review } from './referee';
import { nextRandom } from './rng';
import { checkLine } from './rules';
import { pointOnTrack, trackLength, trackProgress } from './track';
import type { Bike, Input, Referee, State, Traits } from './types';

export const DT = 1 / 120;
export const FIELDS = 4;
/** s od przerwania do zatrzymania biegu: widać, co się stało, a zawodnicy zamykają gaz */
const STOPPING = 1.5;

export interface Options {
  opponents?: number; // 0..3
  /** ilu pierwszych zawodników steruje człowiek (split screen: 2) */
  players?: number;
  /** także zawodnik 0 jedzie sam (testy i pomiary) */
  autopilot?: boolean;
  /** ziarno pól startowych i charakterów rywali; ta sama obsada = te same miejsca */
  lineup?: number;
  /** obsada z programu zawodów: pole i cechy każdego motocykla (zastępuje `opponents` i losowanie) */
  riders?: { field: number; traits?: Traits }[];
  /** automatyczny sędzia; bez niego po upadku bieg po prostu trwa */
  referee?: Referee;
}

/** Zawodnicy w polach startowych; taśma jeszcze opuszczona. Gracze to pierwsi zawodnicy. */
export function createState(cfg: Config, seed: number, options: Options = {}): State {
  const { players = 1, autopilot = false, lineup = seed, riders } = options;
  const opponents = riders ? riders.length - 1 : (options.opponents ?? FIELDS - 1);
  const draw = { rng: lineup | 0 };
  const state: State = {
    time: 0,
    step: 0,
    rng: seed | 0,
    phase: 'ready',
    tapeUpAt: 0,
    offender: null,
    bikes: [],
    incidents: [],
    referee: options.referee ?? null,
    stop: null,
    drivers: [],
  };
  const { ready, minWait, maxWait } = cfg.start;
  state.tapeUpAt = ready + minWait + nextRandom(state) * (maxWait - minWait);

  // losowanie pól (pole 0 przy krawężniku); samotny zawodnik dostaje pole 1
  const fields = [1, 0, 2, 3];
  if (opponents > 0) {
    for (let i = fields.length - 1; i > 0; i--) {
      const j = Math.floor(nextRandom(draw) * (i + 1));
      [fields[i], fields[j]] = [fields[j]!, fields[i]!];
    }
  }
  const length = trackLength(cfg);
  for (let i = 0; i <= opponents; i++) {
    const offset = (cfg.track.straightWidth / FIELDS) * ((riders?.[i]!.field ?? fields[i]!) + 0.5);
    const start = pointOnTrack(cfg, -1.4 / length, offset); // tuż przed linią
    const bike = createBike(start.x, start.y, start.heading);
    bike.distance = -1.4;
    bike.lane = offset;
    bike.trail = bike.distance;
    const bot = i >= players || autopilot;
    const traits = riders?.[i]!.traits;
    if (bot) bike.grip = cfg.ai.levels[cfg.ai.level]!.grip * (traits?.speed ?? 1);
    state.bikes.push(bike);
    state.drivers.push(bot ? createDriver(draw, cfg, traits) : null);
  }
  for (const { bike, as } of options.referee?.out ?? []) {
    const b = state.bikes[bike]!;
    Object.assign(b, { x: 0, y: 0, absent: true, excluded: as === 'excluded', fallen: as === 'fallen' }); // na środku murawy
  }
  return state;
}

export const raceTime = (s: State) =>
  s.phase === 'racing' || s.phase === 'stopped' || s.phase === 'finished' ? s.time - s.tapeUpAt : 0;

/** Czy zawodnik ma w tym biegu miejsce: dojechał albo zaliczył mu je sędzia. */
export const isPlaced = (b: Bike) => b.finishTime !== null || b.placed !== null;

/** Kolejność zawodników (indeksy): najpierw meta według czasu, potem dystans, na końcu upadki. Zaliczone miejsca przepychają resztę. */
export function standings(state: State): number[] {
  const rank = (i: number) => {
    const b = state.bikes[i]!;
    if (b.finishTime !== null) return 2e6 - b.finishTime;
    return isOut(b) ? b.distance - 1e6 : b.distance;
  };
  const all = state.bikes.map((_, i) => i).sort((a, b) => rank(b) - rank(a));
  const order = all.filter((i) => state.bikes[i]!.placed === null);
  const kept = all.filter((i) => state.bikes[i]!.placed !== null).sort((a, b) => state.bikes[a]!.placed! - state.bikes[b]!.placed!);
  for (const i of kept) {
    const riding = order.filter((k) => !isOut(state.bikes[k]!) || state.bikes[k]!.placed !== null).length;
    order.splice(Math.min(state.bikes[i]!.placed!, riding), 0, i);
  }
  return order;
}

const IDLE: Input = { throttle: 0, steer: 0 };

/** Bieg przerwany falstartem albo przez sędziego: symulacja stoi, dalej jest tylko powtórka. */
export const isHalted = (s: State) => s.phase === 'falseStart' || s.phase === 'stopped';

export function step(state: State, inputs: Input[], cfg: Config) {
  if (isHalted(state)) return;
  state.step += 1;
  state.time = state.step * DT;

  if (state.phase === 'ready' || state.phase === 'set') {
    const early = inputs.findIndex((input, i) => input.throttle > 0 && !state.bikes[i]?.absent);
    if (early >= 0) {
      state.phase = 'falseStart';
      state.offender = early;
    } else if (state.time >= state.tapeUpAt) {
      state.phase = 'racing';
    } else if (state.time >= cfg.start.ready) {
      state.phase = 'set';
    }
    return;
  }

  // wszystkie decyzje zapadają na tym samym stanie, dopiero potem ruch
  const chosen = state.bikes.map((b, i) => {
    const input = state.drivers[i] ? (isOut(b) ? IDLE : driverInput(state, i, cfg)) : (inputs[i] ?? IDLE);
    return state.stop ? { throttle: 0, steer: input.steer } : input;
  });
  const from = state.bikes.map((b) => ({ x: b.x, y: b.y }));
  const down = state.bikes.map((b) => b.fallen);
  const length = trackLength(cfg);
  state.bikes.forEach((b, i) => {
    if (b.absent) return;
    const input = chosen[i]!;
    // po mecie gaz zamknięty, motocykl dotacza się
    const coasting = { throttle: 0, steer: b.excluded ? 0 : input.steer };
    stepBike(b, b.finishTime === null && !b.excluded ? input : coasting, cfg, DT);
  });
  collide(state.bikes, cfg);
  if (!state.stop) state.bikes.forEach((b) => checkLine(b, state.bikes, cfg));
  state.bikes.forEach((b, i) => {
    let moved = trackProgress(cfg, b.x, b.y) - trackProgress(cfg, from[i]!.x, from[i]!.y);
    if (moved > length / 2) moved -= length;
    if (moved < -length / 2) moved += length;
    b.distance += moved;
    if (!state.stop) updateLaps(b, from[i]!, state.time - state.tapeUpAt, cfg);
    remember(b, cfg, DT);
  });
  review(state, down, cfg);
  if (state.stop) {
    if (state.time - state.stop.at >= STOPPING) state.phase = 'stopped';
    return;
  }
  const done = state.bikes.every((b) => isOut(b) || b.finishTime !== null);
  if (done || state.time - state.tapeUpAt >= cfg.race.timeLimit) state.phase = 'finished';
}
