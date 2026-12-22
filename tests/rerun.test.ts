import { describe, expect, it } from 'vitest';
import { createTournament, record, useRerun } from '../src/competition/tournament';
import { defaultConfig } from '../src/sim/config';
import { inFirstBend } from '../src/sim/rules';
import { createState } from '../src/sim/sim';
import { pointOnTrack } from '../src/sim/track';

const cfg = defaultConfig();
/** Motocykl w ułamku `s` okrążenia od startu, z podanym następnym punktem kontrolnym. */
const at = (s: number, nextGate: number, laps = 0) => ({
  ...createState(cfg, 1).bikes[0]!,
  ...pointOnTrack(cfg, s, 3),
  nextGate,
  lapTimes: Array(laps).fill(15) as number[],
});

describe('pierwszy łuk', () => {
  it('trwa od taśmy do wyjścia z pierwszego łuku', () => {
    expect(inFirstBend(cfg, createState(cfg, 1).bikes[0]!)).toBe(true);
    expect(inFirstBend(cfg, at(0.2, 1))).toBe(true); // wejście
    expect(inFirstBend(cfg, at(0.3, 2))).toBe(true); // za szczytem łuku
  });

  it('kończy się na przeciwległej prostej i nie wraca na kolejnych okrążeniach', () => {
    expect(inFirstBend(cfg, at(0.5, 2))).toBe(false);
    expect(inFirstBend(cfg, at(0.75, 3))).toBe(false);
    expect(inFirstBend(cfg, at(0.95, 0))).toBe(false); // prosta startowa przed metą
    expect(inFirstBend(cfg, at(0.25, 1, 1))).toBe(false); // ten sam łuk, drugie okrążenie
  });
});

describe('powtórka w turnieju', () => {
  it('jest jedna na cały turniej, także po kolejnych biegach', () => {
    const t = createTournament(1, 1, 0);
    expect(useRerun(t)).toBe(true);
    record(t, []);
    expect(useRerun(t)).toBe(false);
  });
});
