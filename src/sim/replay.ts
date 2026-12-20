/*
 * Zapis przejazdu: ziarno, obsada i same zmiany wejść graczy. Boty i fizykę
 * symulacja odtwarza sama.
 */
import type { Config } from './config';
import { createState, standings, step, type Options } from './sim';
import type { Venue } from './tracks';
import type { Input, State } from './types';
import { configHash, isRanked, raceConfig, SIM_VERSION } from './version';

/** [numer kroku, gracz, gaz, skręt]: od tego kroku obowiązuje nowa wartość. */
export type Change = [number, number, number, number];

export interface ReplayRecord {
  sim: number;
  config: string;
  venue: Venue;
  level: number;
  seed: number;
  options: Options;
  steps: number;
  inputs: Change[];
  /** false: bieg na zmienionej konfiguracji, nie liczy się do rankingu */
  ranked: boolean;
}

export type Recorder = ReturnType<typeof createRecorder>;

/** Prowadzi bieg i zapisuje to, co dostała symulacja. */
export function createRecorder(cfg: Config, seed: number, options: Options) {
  const state = createState(cfg, seed, options);
  const players = options.autopilot ? 0 : (options.players ?? 1);
  const last: Input[] = Array.from({ length: players }, () => ({ throttle: 0, steer: 0 }));
  const inputs: Change[] = [];
  const start = { sim: SIM_VERSION, config: configHash(cfg), venue: cfg.track.venue, level: cfg.ai.level, seed, options: structuredClone(options) };
  let ranked = isRanked(cfg);

  return {
    state,
    step(current: Input[]) {
      if (state.phase === 'falseStart') return;
      last.forEach((before, i) => {
        const { throttle, steer } = current[i] ?? { throttle: 0, steer: 0 };
        if (throttle === before.throttle && steer === before.steer) return;
        last[i] = { throttle, steer };
        inputs.push([state.step, i, throttle, steer]);
      });
      step(state, last, cfg);
    },
    /** Ktoś zmienił konfigurację w trakcie biegu. */
    taint() {
      ranked = false;
    },
    record: (): ReplayRecord => ({ ...start, steps: state.step, inputs: inputs.slice(), ranked }),
  };
}

export interface ReplayResult {
  phase: State['phase'];
  /** indeksy zawodników od pierwszego miejsca */
  order: number[];
  riders: { time: number | null; laps: number[]; fallen: boolean; excluded: boolean }[];
  state: State;
}

/** Rozgrywa zapisany bieg od nowa. Rzuca, gdy tego zapisu nie da się wiernie odtworzyć. */
export function replay(record: ReplayRecord): ReplayResult {
  if (record.sim !== SIM_VERSION) throw new Error(`inna wersja symulacji: ${record.sim}, obecna ${SIM_VERSION}`);
  const cfg = raceConfig(record.venue, record.level);
  if (record.config !== configHash(cfg)) throw new Error('inna konfiguracja fizyki');
  const state = createState(cfg, record.seed, record.options);
  const current: Input[] = [];
  let next = 0;
  while (state.step < record.steps && state.phase !== 'falseStart') {
    for (let c = record.inputs[next]; c && c[0] <= state.step; c = record.inputs[++next]) current[c[1]] = { throttle: c[2], steer: c[3] };
    step(state, current, cfg);
  }
  return {
    phase: state.phase,
    order: standings(state),
    riders: state.bikes.map((b) => ({ time: b.finishTime, laps: b.lapTimes, fallen: b.fallen, excluded: b.excluded })),
    state,
  };
}
