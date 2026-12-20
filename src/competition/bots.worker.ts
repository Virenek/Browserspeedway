/** Liczy bieg bez gracza poza wątkiem strony (to 2–3 s pracy). */
import type { Config } from '../sim/config';
import { heatResult, runHeat, setupHeat } from './heat';
import type { Heat, Tournament } from './tournament';

export interface Job {
  tournament: Tournament;
  heat: Heat;
  cfg: Config;
  /** gracz wykluczony przed startem */
  without: boolean;
}

addEventListener('message', ({ data }: MessageEvent<Job>) => {
  const setup = setupHeat(data.tournament, data.heat, data.cfg, data.without);
  runHeat(setup.state, data.cfg);
  postMessage(heatResult(setup, data.heat));
});
