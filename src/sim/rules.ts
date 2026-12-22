import { hypot } from './dmath';
import { insideLine, isOut } from './bike';
import type { Config } from './config';
import type { Bike } from './types';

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

/** Od taśmy do wyjścia z pierwszego łuku: upadek w tym miejscu przerywa bieg i wszyscy jadą od nowa. */
export function inFirstBend(cfg: Config, b: Bike) {
  return b.lapTimes.length === 0 && b.nextGate >= 1 && b.nextGate <= 2 && (b.y < 0 || b.x > cfg.track.straightLength / 2);
}
