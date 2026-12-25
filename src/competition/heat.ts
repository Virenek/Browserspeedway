/** Łączy bieg z programu z symulacją. */
import type { Config } from '../sim/config';
import { firstRun } from '../sim/referee';
import { createState, isPlaced, standings, step, type Options } from '../sim/sim';
import type { Out, State } from '../sim/types';
import { RIDERS, type Look } from '../ui/riders';
import { ENTRANTS, PLAYER } from './riders';
import type { Heat, Result, Tournament } from './tournament';

export interface Setup {
  state: State;
  /** ziarno i obsada, żeby bieg dało się nagrać i odtworzyć */
  seed: number;
  options: Options;
  /** wygląd zawodników w kolejności motocykli w symulacji */
  cast: Look[];
  /** zawodnik na każdym motocyklu */
  riders: number[];
  gates: number[];
}

/**
 * Gracz, jeśli jedzie, ma zawsze motocykl 0; kolor kasku wynika z pola.
 * `without`: gracz wykluczony, jadą sami rywale.
 */
export function setupHeat(t: Tournament, heat: Heat, cfg: Config, without = false): Setup {
  const seats = heat.riders
    .map((rider, gate) => ({ rider, gate }))
    .filter((s) => !(without && s.rider === PLAYER))
    .sort((a, b) => Number(b.rider === PLAYER) - Number(a.rider === PLAYER));
  const seed = (t.seed + heat.index * 7919 + t.falseStarts * 104729 + (t.stopped?.times ?? 0) * 15485863) | 0;
  const { full, out } = t.stopped?.referee ?? firstRun();
  // bez gracza numery motocykli przesuwają się o jeden
  const shift = Number(without && heat.riders.includes(PLAYER));
  const options: Options = {
    players: seats[0]!.rider === PLAYER ? 1 : 0,
    riders: seats.map((s) => ({ field: s.gate, traits: ENTRANTS[s.rider]!.traits })),
    referee: { full, out: out.flatMap((o): Out[] => (o.bike < shift ? [] : [{ ...o, bike: o.bike - shift }])) },
  };
  return {
    state: createState(cfg, seed, options),
    seed,
    options,
    cast: seats.map((s) => ({ name: ENTRANTS[s.rider]!.name, color: RIDERS[s.gate]!.color, suit: ENTRANTS[s.rider]!.suit })),
    riders: seats.map((s) => s.rider),
    gates: seats.map((s) => s.gate),
  };
}

const POINTS = [3, 2, 1, 0];

/** Zawodnik z programu, który nie stanął pod taśmą, jest dopisany jako wykluczony. */
export function heatResult(setup: Setup, heat: Heat): Result {
  const { state, riders, gates } = setup;
  const result: Result = standings(state).map((i, place) => {
    const b = state.bikes[i]!;
    const status = b.finishTime !== null ? 'finished' : b.placed !== null ? 'placed' : b.excluded ? 'excluded' : b.fallen ? 'fallen' : 'unfinished';
    return { rider: riders[i]!, gate: gates[i]!, status, time: b.finishTime, points: isPlaced(b) ? POINTS[place]! : 0 };
  });
  for (const [gate, rider] of heat.riders.entries()) {
    if (!riders.includes(rider)) result.push({ rider, gate, status: 'excluded', time: null, points: 0 });
  }
  return result;
}

/** Rozgrywa bieg bez graczy do końca, bez rysowania. */
export function runHeat(state: State, cfg: Config) {
  while (state.phase !== 'finished') step(state, [], cfg);
}
