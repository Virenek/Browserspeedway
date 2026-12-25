/** Ustawianie motocykli do testów sędziego: wszyscy na przeciwległej prostej toru klasycznego. */
import { trackLength } from '../src/sim/track';
import type { Fault, State } from '../src/sim/types';
import { raceConfig } from '../src/sim/version';

export const cfg = raceConfig('classic', 1);

/** Bieg w toku; nikt nie ma w pobliżu nikogo, dopóki test go nie ustawi. */
export function spread(state: State) {
  state.phase = 'racing';
  state.tapeUpAt = 0;
  state.bikes.forEach((_, i) => put(state, i, { x: 35 - i * 18, offset: 3 + i * 2.5 }));
  return state;
}

/**
 * Jazda w stronę −x. `x`: im mniejszy, tym dalej z przodu; `offset`: od krawężnika;
 * `out`: prędkość w stronę bandy; `was`: odległość od krawężnika przed chwilą.
 */
export function put(state: State, i: number, at: { x: number; offset: number; v?: number; out?: number; was?: number; lap?: number }) {
  const { x, offset, v = 20, out = 0, was = offset, lap = 1 } = at;
  Object.assign(state.bikes[i]!, {
    x, y: cfg.track.radius - 1 + offset, vx: -v, vy: out, heading: Math.atan2(out, -v), lane: was,
    distance: trackLength(cfg) * (lap + 0.5) - x, nextGate: 3, lapTimes: Array(lap).fill(15), throttle: 1,
  });
}

/** Zawodnik 1 zajeżdża drogę zawodnikowi 0, który przez to upada. */
export function foul(state: State, lap = 1) {
  put(state, 0, { x: 2.2, offset: 5, v: 27, lap });
  put(state, 1, { x: 0, offset: 5.3, v: 18, was: 7.5, lap });
}

/** Zawodnicy 0 i 1 zjeżdżają do siebie tak samo; zawodnik 0 upada. */
export function clash(state: State, lap = 1) {
  put(state, 0, { x: 0.3, offset: 6, v: 20, out: -4.5, was: 8, lap });
  put(state, 1, { x: 0, offset: 4.9, v: 20, out: 4.5, was: 2.9, lap });
}

/** Zawodnik wjeżdża prosto w bandę. */
export const wreck = (state: State, i: number, x: number, lap = 1) => put(state, i, { x, offset: 11, v: 15, out: 12, lap });

/** Zawodnik i upada w bandzie, chwilę po kontakcie z `by`; bez `how` nie wiadomo, kto zawinił. */
export function knocked(state: State, i: number, x: number, by: number, how: Fault | null = null, lap = 1) {
  wreck(state, i, x, lap);
  Object.assign(state.bikes[i]!, { contact: { by, fault: how && by, how, force: 5 }, contactLeft: 1 });
}
