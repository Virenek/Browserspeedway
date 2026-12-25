import { hypot } from './dmath';
import { insideLine, isOut } from './bike';
import type { Config } from './config';
import type { Bike } from './types';

/** m prostej przed łukiem i za nim, na których tor jazdy już się zmienia */
const BEND_APPROACH = 15;

/**
 * Obie koła za wewnętrzną linią = koniec biegu dla zawodnika. Wyjątek: wypchnięty
 * przez rywala albo omija leżącego (musi wtedy szybko wrócić na tor).
 */
export function checkLine(b: Bike, others: Bike[], cfg: Config) {
  if (isOut(b) || b.finishTime !== null || b.pushed > 0 || !insideLine(b, cfg)) return;
  const avoiding = others.some(
    (o) => o !== b && o.fallen && hypot(o.x - b.x, o.y - b.y) < cfg.rules.avoidRadius,
  );
  if (!avoiding) b.excluded = true;
}

/** Łuk razem z dojazdem do niego i wyjazdem: tam każdy zmienia odległość od krawężnika. */
export const inBend = (cfg: Config, b: Bike) => Math.abs(b.x) > cfg.track.straightLength / 2 - BEND_APPROACH;

/** Od taśmy do wyjścia z pierwszego łuku: w tym tłoku sędzia ostrożniej wskazuje winnego. */
export function inFirstBend(cfg: Config, b: Bike) {
  return b.lapTimes.length === 0 && b.nextGate >= 1 && b.nextGate <= 2 && (b.y < 0 || b.x > cfg.track.straightLength / 2);
}
