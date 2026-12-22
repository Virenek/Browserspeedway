import { speedOf } from '../sim/bike';
import type { Bike } from '../sim/types';

/** tempo pętli silnika na wolnych obrotach i przy pełnym gazie w ślizgu */
const IDLE_RATE = 0.55;
const FULL_RATE = 1.35;
const IDLE_RPM = 2500;
const FULL_RPM = 13000;

/**
 * Tempo nagrania silnika, wspólne dla dźwięku i obrotomierza: rośnie z prędkością,
 * buksujące w ślizgu koło dodaje; bez gazu wolne obroty.
 */
export function engineRate(b: Bike): number {
  return IDLE_RATE + b.throttle * (0.3 + 0.3 * Math.min(1, speedOf(b) / 25) + 0.2 * Math.min(1, Math.abs(b.slip)));
}

/** Obroty na minutę do pokazania; symulacja ich nie liczy, to ta sama umowna wartość, którą słychać. */
export function engineRpm(b: Bike): number {
  return IDLE_RPM + ((engineRate(b) - IDLE_RATE) / (FULL_RATE - IDLE_RATE)) * (FULL_RPM - IDLE_RPM);
}
