import { describe, expect, it } from 'vitest';
import { heatResult, setupHeat } from '../src/competition/heat';
import { PLAYER } from '../src/competition/riders';
import { createTournament, heatAt, interrupt, playerRides, record, useRerun, type Heat } from '../src/competition/tournament';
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

describe('sędzia w turnieju', () => {
  const t = createTournament(1, 1, 0);
  const heat = Array.from({ length: 20 }, (_, i) => heatAt(t, i)!).find(playerRides) as Heat;
  const rival = setupHeat(t, heat, cfg).riders[2]!;

  it('powtórka bez winnego rywala: te same pola, wykluczony ma 0 punktów, a gracz nie traci swojej powtórki', () => {
    const first = setupHeat(t, heat, cfg);
    interrupt(t, { full: true, out: [{ bike: 2, as: 'excluded' }] });
    const again = setupHeat(JSON.parse(JSON.stringify(t)), heat, cfg); // jak po zapisie i powrocie do gry
    expect(again.gates).toEqual(first.gates);
    expect(again.seed).not.toBe(first.seed);
    expect(again.state.bikes.map((b) => b.absent)).toEqual([false, false, true, false]);
    expect(heatResult(again, heat).find((e) => e.rider === rival)).toMatchObject({ status: 'excluded', points: 0 });
    expect(t.rerunUsed).toBeFalsy();
  });

  it('gdy potem wypada gracz, wykluczony rywal nadal nie jedzie', () => {
    const { state, riders } = setupHeat(t, heat, cfg, true);
    expect(riders).not.toContain(PLAYER);
    expect(state.bikes.map((b, i) => b.absent && riders[i])).toEqual(riders.map((r) => r === rival && rival));
  });

  it('zaliczone miejsce daje punkty, a następny bieg zaczyna się w pełnej obsadzie', () => {
    const setup = setupHeat(createTournament(1, 1, 0), heat, cfg);
    setup.state.bikes.forEach((b, i) => Object.assign(b, i === 0 ? { fallen: true, placed: 1 } : { finishTime: 60 + i }));
    expect(heatResult(setup, heat)[1]).toMatchObject({ rider: PLAYER, status: 'placed', points: 2 });
    record(t, []);
    expect(setupHeat(t, heat, cfg).state.bikes.some((b) => b.absent)).toBe(false);
  });
});
