/*
 * Wzorcowe przejazdy: ten sam zapis musi dać ten sam stan w Node i w każdej przeglądarce.
 * Po zamierzonej zmianie fizyki: podbij SIM_VERSION i uruchom `npm run golden`.
 */
import { createRecorder, replay, type ReplayRecord } from '../src/sim/replay';
import { TRACKS } from '../src/sim/tracks';
import { hash, raceConfig, SIM_VERSION } from '../src/sim/version';

export interface Golden {
  sim: number;
  runs: { record: ReplayRecord; hash: string }[];
}

/** Po jednym biegu botów na tor i jeden przejazd z wejściami gracza. */
export function makeGolden(): Golden {
  const records = TRACKS.map((t, i) => {
    const rec = createRecorder(raceConfig(t.dims.venue, i % 3), 100 + i, { autopilot: true });
    while (rec.state.phase !== 'finished') rec.step([]);
    return rec.record();
  });
  const solo = createRecorder(raceConfig('classic', 2), 7, {});
  while (solo.state.phase !== 'finished') {
    const s = solo.state;
    solo.step([{ throttle: s.phase === 'racing' ? 1 : 0, steer: s.phase === 'racing' && s.step % 300 < 110 ? -1 : 0 }]);
  }
  records.push(solo.record());
  return { sim: SIM_VERSION, runs: records.map((record) => ({ record, hash: hash(replay(record).state) })) };
}

/** Opisy różnic; pusta tablica = zgodność. */
export function check(golden: Golden): string[] {
  if (golden.sim !== SIM_VERSION) return [`wzorzec jest z wersji ${golden.sim}, symulacja ma ${SIM_VERSION}: npm run golden`];
  return golden.runs.flatMap(({ record, hash: expected }, i) => {
    const got = hash(replay(record).state);
    return got === expected ? [] : [`przejazd ${i} (${record.venue}): ${got} zamiast ${expected}`];
  });
}
