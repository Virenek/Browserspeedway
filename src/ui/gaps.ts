import { isOut } from '../sim/bike';
import { raceTime } from '../sim/sim';
import type { State } from '../sim/types';

const STEP = 1; // m między zapamiętanymi punktami
const SHIFT = 10; // start jest tuż przed linią, więc dystans bywa ujemny

const slot = (distance: number) => Math.floor((distance + SHIFT) / STEP);

/**
 * Różnica w sekundach: ile czasu dzieli dwóch zawodników w tym samym miejscu toru.
 * Pamięta, kiedy każdy mijał kolejne metry. Tylko czyta stan symulacji.
 */
export function createGaps() {
  let current: State | null = null;
  let marks: number[][] = [];
  let last: { d: number; t: number }[] = [];

  return {
    update(state: State) {
      if (state !== current) {
        current = state;
        marks = state.bikes.map(() => []);
        last = state.bikes.map((b) => ({ d: b.distance, t: 0 }));
      }
      const t = raceTime(state);
      state.bikes.forEach((b, i) => {
        const from = last[i]!;
        if (b.distance <= from.d) return;
        for (let k = slot(from.d) + 1; k <= slot(b.distance); k++) {
          const share = (k * STEP - SHIFT - from.d) / (b.distance - from.d);
          marks[i]![k] ??= from.t + (t - from.t) * share;
        }
        last[i] = { d: b.distance, t };
      });
      // postój nie może rozciągnąć następnego odcinka
      last.forEach((l) => (l.t = t));
    },

    /** Dodatnia: rywal jest przede mną; ujemna: za mną; null: jeszcze nie wiadomo. */
    to(state: State, rival: number, me = 0): number | null {
      const mine = state.bikes[me]!;
      const theirs = state.bikes[rival]!;
      if (mine.finishTime !== null || theirs.finishTime !== null) {
        if (mine.finishTime !== null && theirs.finishTime !== null) return mine.finishTime - theirs.finishTime;
        if (mine.finishTime !== null) return null;
      }
      if (isOut(theirs) || isOut(mine)) return null;
      const ahead = theirs.distance > mine.distance;
      const leader = ahead ? rival : me;
      const distance = ahead ? mine.distance : theirs.distance;
      const k = slot(distance);
      const a = marks[leader]?.[k];
      const b = marks[leader]?.[k + 1] ?? a;
      if (a === undefined || b === undefined) return null;
      const share = (distance + SHIFT) / STEP - k;
      const gap = Math.max(0, raceTime(state) - (a + (b - a) * share));
      return ahead ? gap : -gap;
    },
  };
}

export interface Chaser {
  rider: number;
  /** metry w bok względem kierunku jazdy, dodatnie = po lewej */
  side: number;
  distance: number;
}

/** Rywale blisko za plecami, czyli tam, gdzie kamera ich nie pokazuje. */
export function chasers(state: State, range = 15, me = 0): Chaser[] {
  const mine = state.bikes[me]!;
  if (isOut(mine) || mine.finishTime !== null) return [];
  const moving = Math.hypot(mine.vx, mine.vy) > 3;
  const course = moving ? Math.atan2(mine.vy, mine.vx) : mine.heading;
  const fx = Math.cos(course);
  const fy = Math.sin(course);
  return state.bikes.flatMap((other, rider) => {
    if (rider === me || isOut(other) || other.finishTime !== null) return [];
    const dx = other.x - mine.x;
    const dy = other.y - mine.y;
    const distance = Math.hypot(dx, dy);
    if (dx * fx + dy * fy > -0.8 || distance > range) return [];
    return [{ rider, side: dy * fx - dx * fy, distance }];
  });
}
