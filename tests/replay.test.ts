import { describe, expect, it } from 'vitest';
import { setupHeat } from '../src/competition/heat';
import { createTournament, nextHeat } from '../src/competition/tournament';
import { createRecorder, replay, type Recorder } from '../src/sim/replay';
import { standings } from '../src/sim/sim';
import type { Input } from '../src/sim/types';
import { configHash, isRanked, raceConfig, SIM_VERSION } from '../src/sim/version';

const IDLE: Input = { throttle: 0, steer: 0 };

/** Rusza po taśmie i co chwilę skręca; każdy gracz trochę inaczej. */
function drive(recorder: Recorder, players: number) {
  const s = recorder.state;
  while (s.phase !== 'finished' && s.phase !== 'falseStart') {
    const racing = s.phase === 'racing';
    recorder.step(
      Array.from({ length: players }, (_, i) => (racing ? { throttle: 1, steer: (s.step + i * 37) % 300 < 110 ? -1 : 0 } : IDLE)),
    );
  }
}

/** Zapis przechodzi przez JSON, tak jak przez sieć albo pamięć przeglądarki. */
function expectSame(recorder: Recorder) {
  const record = JSON.parse(JSON.stringify(recorder.record()));
  const result = replay(record);
  expect(result.state).toEqual(recorder.state);
  expect(result.order).toEqual(standings(recorder.state));
  expect(result.riders.map((r) => r.time)).toEqual(recorder.state.bikes.map((b) => b.finishTime));
  return { record, result };
}

describe('replay', { timeout: 60000 }, () => {
  it('czasówka solo: ten sam czas co do bitu, wejścia zapisane jako zmiany', () => {
    const rec = createRecorder(raceConfig('classic', 1), 5, { opponents: 0 });
    drive(rec, 1);
    const { record } = expectSame(rec);
    expect(record.inputs.length).toBeLessThan(record.steps / 20);
    expect(record.sim).toBe(SIM_VERSION);
  });

  it('przerwany bieg odtwarza się do przerwania, choćby zapis obiecywał więcej kroków', () => {
    const rec = createRecorder(raceConfig('classic', 1), 1, { players: 2, referee: { full: true, out: [] } });
    const s = rec.state;
    // gracz 1 pół sekundy po starcie skręca na jadących obok
    while (s.phase !== 'stopped' && s.phase !== 'finished') {
      const t = s.time - s.tapeUpAt;
      const gas = s.phase === 'racing' ? 1 : 0;
      rec.step([{ throttle: gas, steer: 0 }, { throttle: gas, steer: gas && t > 0.5 && t < 1 ? 1 : 0 }]);
    }
    expect(s.phase).toBe('stopped');
    const { record } = expectSame(rec);
    expect(replay({ ...record, steps: record.steps + 1000 }).state).toEqual(s);
  });

  it('bieg z botami i split screen', () => {
    for (const players of [1, 2]) {
      const rec = createRecorder(raceConfig('torun', 2), 11, { players, lineup: 4 });
      drive(rec, players);
      expectSame(rec);
    }
  });

  it('falstart', () => {
    const rec = createRecorder(raceConfig('rybnik', 0), 2, {});
    rec.step([{ throttle: 1, steer: 0 }]);
    const { result } = expectSame(rec);
    expect(result.phase).toBe('falseStart');
  });

  it('bieg turniejowy z obsadą z programu', () => {
    const cfg = raceConfig('leszno', 1);
    const tour = createTournament(9, 1, 3);
    const setup = setupHeat(tour, nextHeat(tour)!, cfg);
    const rec = createRecorder(cfg, setup.seed, setup.options);
    expect(rec.state).toEqual(setup.state);
    drive(rec, setup.options.players!);
    expectSame(rec);
  });

  it('odrzuca inną wersję symulacji i inną konfigurację', () => {
    const rec = createRecorder(raceConfig('classic', 1), 5, { opponents: 0 });
    const record = rec.record();
    expect(() => replay({ ...record, sim: SIM_VERSION + 1 })).toThrow(/wersj/);
    expect(() => replay({ ...record, config: 'x' })).toThrow(/konfiguracj/);
  });
});

describe('rankingowość', () => {
  it('tor i poziom nie przeszkadzają, strojenie tak', () => {
    expect(isRanked(raceConfig('wroclaw', 2))).toBe(true);
    const tuned = raceConfig('classic', 1);
    tuned.tyre.mu += 0.01;
    expect(isRanked(tuned)).toBe(false);
    expect(configHash(tuned)).not.toBe(configHash(raceConfig('classic', 1)));
    expect(createRecorder(tuned, 1, {}).record().ranked).toBe(false);
  });

  it('bieg strojony w trakcie zostaje nierankingowy po przywróceniu wartości', () => {
    const rec = createRecorder(raceConfig('classic', 1), 1, {});
    rec.taint();
    expect(rec.record().ranked).toBe(false);
  });
});
