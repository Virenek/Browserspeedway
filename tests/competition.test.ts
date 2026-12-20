import { describe, expect, it } from 'vitest';
import { heatResult, runHeat, setupHeat } from '../src/competition/heat';
import { PROGRAM } from '../src/competition/program';
import { PLAYER } from '../src/competition/riders';
import {
  classification,
  createTournament,
  heatAt,
  nextHeat,
  playerRides,
  record,
  table,
  type Heat,
  type Result,
  type Tournament,
} from '../src/competition/tournament';
import { defaultConfig } from '../src/sim/config';
import { tournamentHtml } from '../src/ui/tournament';

describe('program turnieju', () => {
  it('20 biegów, każdy jedzie 5 razy i z każdym spotyka się raz', () => {
    expect(PROGRAM).toHaveLength(20);
    const pairs = PROGRAM.flatMap((h) => h.flatMap((a) => h.filter((b) => b > a).map((b) => `${a}-${b}`)));
    expect(pairs).toHaveLength(120);
    expect(new Set(pairs).size).toBe(120);
  });

  it('każdy startuje z każdego pola co najmniej raz', () => {
    for (let rider = 0; rider < 16; rider++) {
      const gates = [0, 1, 2, 3].map((g) => PROGRAM.filter((h) => h[g] === rider).length);
      expect([...gates].sort()).toEqual([1, 1, 1, 2]);
    }
  });
});

/** Wygrywa zawsze niższy indeks zawodnika. */
const byIndex = (heat: Heat): Result =>
  [...heat.riders]
    .sort((a, b) => a - b)
    .map((rider, place) => ({ rider, gate: heat.riders.indexOf(rider), status: 'finished', time: 60 + place, points: 3 - place }));

const playUntil = (t: Tournament, heats: number) => {
  while (t.results.length < heats) record(t, byIndex(nextHeat(t)!));
  return t;
};

describe('przebieg turnieju', () => {
  it('po rundzie zasadniczej 3–6 jadą baraż, a finał to 1–2 i dwaj z barażu', () => {
    const t = playUntil(createTournament(5, 1, 0), 20);
    expect(table(t).map((r) => r.rider)).toEqual([...Array(16).keys()]);
    expect(nextHeat(t)).toMatchObject({ title: 'Baraż', riders: [2, 3, 4, 5] });
    playUntil(t, 21);
    expect(nextHeat(t)).toMatchObject({ title: 'Finał', riders: [0, 1, 2, 3] });
    playUntil(t, 22);
    expect(nextHeat(t)).toBeNull();
    expect(classification(t).map((r) => r.rider)).toEqual([...Array(16).keys()]);
    expect(tournamentHtml(t)).toContain('Zwycięzca: Gracz');
  });

  it('finału nie widać, zanim nie pojedzie baraż', () => {
    expect(heatAt(playUntil(createTournament(5, 1, 0), 20), 21)).toBeNull();
  });
});

describe('bieg turniejowy w symulacji', () => {
  const cfg = defaultConfig();
  const t = createTournament(11, 1, 0);
  let heat = nextHeat(t)!;
  while (!playerRides(heat)) heat = heatAt(t, heat.index + 1)!;

  it('gracz ma motocykl 0 i kask w kolorze swojego pola', () => {
    const setup = setupHeat(t, heat, cfg);
    expect(setup.riders[0]).toBe(PLAYER);
    expect(setup.gates[0]).toBe(heat.riders.indexOf(PLAYER));
    expect(setup.state.drivers.map((d) => d === null)).toEqual([true, false, false, false]);
  });

  it('wykluczony gracz dostaje zero, a rywale rozgrywają bieg', () => {
    const setup = setupHeat(t, heat, cfg, true);
    runHeat(setup.state, cfg);
    const result = heatResult(setup, heat);
    expect(result).toHaveLength(4);
    expect(result[3]).toMatchObject({ rider: PLAYER, status: 'excluded', points: 0 });
    expect(result[0]!.points).toBe(3);
  });
});
