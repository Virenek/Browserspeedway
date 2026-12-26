/** Biegi rywali: kilka naraz, w workerach, więc strona się nie zacina, a wynik może być gotowy, zanim będzie potrzebny. */
import type { Config } from '../sim/config';
import type { Job } from './bots.worker';
import type { Heat, Result, Tournament } from './tournament';

/** Rdzeń zostaje dla strony i dla karty graficznej; więcej niż 4 biegi naraz prawie nic nie dają. */
const workerLimit = () => Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));

const spawnWorker = () => new Worker(new URL('./bots.worker.ts', import.meta.url), { type: 'module' });

export function createBots(cfg: Config, spawn = spawnWorker, limit = workerLimit()) {
  /** numer biegu → wynik, także ten, który się jeszcze liczy; tylko z jednego turnieju, więc przed następnym trzeba `stop()` */
  const results = new Map<number, Promise<Result>>();
  let queue: { job: Job; done: (result: Result) => void }[] = [];
  const workers = new Set<Worker>();

  const feed = (worker: Worker) => {
    const task = queue.shift();
    if (!task) {
      worker.terminate();
      workers.delete(worker);
      return;
    }
    worker.onmessage = ({ data }: MessageEvent<Result>) => {
      task.done(data);
      feed(worker);
    };
    worker.postMessage(task.job);
  };

  return {
    /** Wynik biegu bez gracza; każdy liczy się raz. `without`: gracz wykluczony, jadą sami rywale. */
    run(t: Tournament, heat: Heat, without = false): Promise<Result> {
      const known = results.get(heat.index);
      if (known) return known;
      // falstarty i decyzje sędziego dotyczą tylko biegu gracza; biegi po nim zaczynają od zera
      const tournament: Tournament = without ? { ...t } : { ...t, falseStarts: 0, stopped: undefined };
      const result = new Promise<Result>((done) => queue.push({ job: { tournament, heat, cfg, without }, done }));
      results.set(heat.index, result);
      if (workers.size < limit) {
        const worker = spawn();
        workers.add(worker);
        feed(worker);
      }
      return result;
    },
    /** Koniec turnieju albo wyjście: nic się już nie liczy, a obiecane wyniki nie nadejdą. */
    stop() {
      for (const worker of workers) worker.terminate();
      workers.clear();
      queue = [];
      results.clear();
    },
  };
}
