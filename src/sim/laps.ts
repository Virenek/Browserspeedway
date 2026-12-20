import type { Config } from './config';
import { crossedGate, GATES } from './track';
import type { Bike } from './types';

export const lapsDone = (b: Bike) => b.lapTimes.length;

/** Okrążenie liczy się dopiero po zaliczeniu wszystkich punktów po kolei. */
export function updateLaps(
  b: Bike,
  from: { x: number; y: number },
  raceTime: number,
  cfg: Config,
) {
  if (b.finishTime !== null || b.fallen || b.excluded || !crossedGate(cfg, b.nextGate, from, b)) return;
  if (b.nextGate === 0) {
    const before = b.lapTimes.reduce((sum, t) => sum + t, 0);
    b.lapTimes.push(raceTime - before);
    if (b.lapTimes.length >= cfg.race.laps) b.finishTime = raceTime;
  }
  b.nextGate = (b.nextGate + 1) % GATES;
}
