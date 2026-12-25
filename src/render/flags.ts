import type { State } from '../sim/types';

/*
 * Sygnały flagami według dodatku FIM do wyścigów torowych (70.2.4.11–12): kierownik startu
 * pokazuje ostatnie okrążenie, metę, a przy przerwaniu i wykluczeniu powtarza decyzję
 * flagą i tarczą w kolorze kasku; sędziowie wirażowi mają flagi czerwone.
 * Same sygnały, bez Three.js, żeby dało się je sprawdzić testem.
 */

export type Signal = 'none' | 'lastLap' | 'finish' | 'red';

export interface Signals {
  /** flaga kierownika startu */
  starter: Signal;
  /** bieg przerwany: czerwone flagi na łukach */
  red: boolean;
  /** numer wykluczonego, którego kolor pokazuje tarcza */
  disc: number | null;
}

/** ile metrów przed linią flaga idzie w górę i jak długo za nią zostaje */
const BEFORE = 55;
const AFTER = 40;

export function flagSignals(state: State, laps: number, length: number): Signals {
  if (state.phase === 'falseStart') return { starter: 'red', red: true, disc: state.offender };

  if (state.stop) return { starter: 'red', red: true, disc: state.stop.incident.cause === 'foul' ? state.stop.incident.by : null };

  const excluded = state.bikes.findIndex((b) => b.excluded);
  const disc = excluded < 0 ? null : excluded;
  if (state.phase === 'finished') return { starter: 'finish', red: false, disc };

  let lead = 0;
  for (const b of state.bikes) if (!b.fallen && !b.excluded) lead = Math.max(lead, b.distance);
  const last = (laps - 1) * length;
  const starter =
    lead > laps * length - BEFORE ? 'finish' : lead > last - BEFORE && lead < last + AFTER ? 'lastLap' : 'none';
  return { starter, red: false, disc };
}
