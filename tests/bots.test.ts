import { describe, expect, it } from 'vitest';
import { createBots } from '../src/competition/bots';
import type { Job } from '../src/competition/bots.worker';
import { createTournament, heatAt, type Result } from '../src/competition/tournament';
import { defaultConfig } from '../src/sim/config';
import { firstRun } from '../src/sim/referee';

/** Worker, który odpowiada dopiero, gdy test mu każe. */
class FakeWorker {
  onmessage: ((e: { data: Result }) => void) | null = null;
  job: Job | null = null;
  terminated = false;
  postMessage(job: Job) {
    this.job = structuredClone(job);
  }
  terminate() {
    this.terminated = true;
  }
  /** Oddaje wynik, po którym poznać bieg: czas zwycięzcy to jego numer. */
  finish() {
    const { index } = this.job!.heat;
    this.job = null;
    this.onmessage!({ data: [{ rider: 1, gate: 0, status: 'finished', time: index, points: 3 }] });
  }
}

const setup = (limit: number) => {
  const workers: FakeWorker[] = [];
  const spawn = () => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  };
  const t = createTournament(5, 1, 0);
  const bots = createBots(defaultConfig(), spawn, limit);
  const run = (index: number, without = false) => bots.run(t, heatAt(t, index)!, without);
  return { t, bots, run, workers, busy: () => workers.flatMap((w) => (w.job && !w.terminated ? [w.job.heat.index] : [])) };
};

const timeOf = async (result: Promise<Result>) => (await result)[0]!.time;

describe('biegi rywali w workerach', () => {
  it('liczy naraz tyle biegów, ile wolno, a resztę po kolei', async () => {
    const { run, workers, busy } = setup(2);
    const results = [0, 1, 2].map((i) => run(i));
    expect(busy()).toEqual([0, 1]);
    workers[1]!.finish(); // drugi bieg skończył się przed pierwszym
    expect(busy()).toEqual([0, 2]);
    workers[0]!.finish();
    workers[1]!.finish();
    expect(await Promise.all(results.map(timeOf))).toEqual([0, 1, 2]);
    expect(workers.map((w) => w.terminated)).toEqual([true, true]);
  });

  it('bieg zamówiony wcześniej nie liczy się drugi raz', async () => {
    const { run, workers } = setup(4);
    void run(3);
    workers[0]!.finish();
    expect(await timeOf(run(3))).toBe(3);
    expect(workers).toHaveLength(1);
  });

  it('po wyjściu z turnieju nic nie dochodzi, a nowy liczy się od zera', async () => {
    const { bots, run, workers, busy } = setup(1);
    let arrived = 0;
    void run(0).then(() => arrived++);
    void run(1).then(() => arrived++);
    bots.stop();
    expect(workers[0]!.terminated).toBe(true);
    expect(busy()).toEqual([]);
    const fresh = run(0);
    expect(workers).toHaveLength(2);
    workers[1]!.finish();
    expect(await timeOf(fresh)).toBe(0);
    expect(arrived).toBe(0);
  });

  it('falstarty i decyzja sędziego idą tylko z biegiem wykluczonego gracza, a nie z biegami rywali', () => {
    const { t, run, workers } = setup(1);
    t.falseStarts = 2;
    t.stopped = { times: 1, referee: firstRun() };
    void run(0, true);
    void run(1);
    expect(workers[0]!.job).toMatchObject({ without: true, tournament: { falseStarts: 2, stopped: { times: 1 } } });
    workers[0]!.finish();
    expect(workers[0]!.job!.without).toBe(false);
    expect(workers[0]!.job!.tournament.falseStarts).toBe(0);
    expect(workers[0]!.job!.tournament.stopped).toBeUndefined();
  });
});
