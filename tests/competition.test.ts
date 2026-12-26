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
  rivalHeats,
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

describe('biegi rywali', () => {
  const titles = (t: Tournament) => rivalHeats(t).map((h) => h.title);
  /** Gracz z numerem 13 jedzie w biegach 4, 5, 12, 14 i 19. */
  const thirteenth = () => {
    const t = createTournament(5, 1, 0);
    const rest = t.numbers.filter((r) => r !== PLAYER);
    return { ...t, numbers: [...rest.slice(0, 12), PLAYER, ...rest.slice(12)] };
  };

  it('to wszystkie do najbliższego startu gracza', () => {
    const t = thirteenth();
    expect(titles(t)).toEqual(['Bieg 1', 'Bieg 2', 'Bieg 3']);
    expect(titles(playUntil(t, 3))).toEqual([]);
    expect(titles(playUntil(t, 5))).toEqual(['Bieg 6', 'Bieg 7', 'Bieg 8', 'Bieg 9', 'Bieg 10', 'Bieg 11']);
  });

  it('baraż i finał dochodzą dopiero, gdy znana jest ich obsada', () => {
    const last: typeof byIndex = (heat) => byIndex(heat).sort((a, b) => b.rider - a.rider).map((e, i) => ({ ...e, points: 3 - i }));
    const t = thirteenth();
    while (t.results.length < 19) record(t, last(nextHeat(t)!)); // gracz zawsze ostatni
    expect(titles(t)).toEqual(['Bieg 20']);
    record(t, last(nextHeat(t)!));
    expect(titles(t)).toEqual(['Baraż']);
    record(t, last(nextHeat(t)!));
    expect(titles(t)).toEqual(['Finał']);
    record(t, last(nextHeat(t)!));
    expect(titles(t)).toEqual([]);
  });

  it('bieg policzony z wyprzedzeniem jest ten sam co po poprzednich', () => {
    const t = playUntil(thirteenth(), 5);
    const ninth = heatAt(t, 8)!;
    const before = setupHeat(t, ninth, defaultConfig());
    playUntil(t, 8);
    expect(setupHeat(t, nextHeat(t)!, defaultConfig())).toEqual(before);
  });

  it('w czasie czekania widać tabelę z punktami i kto teraz jedzie, ale nie da się ruszyć pod taśmę', () => {
    const t = playUntil(thirteenth(), 7);
    const html = tournamentHtml(t, true);
    expect(html).toContain('Teraz: Bieg 8 z 20');
    expect(html).toContain('class="standings"');
    expect(html).toContain('Jadą rywale…');
    expect(html).not.toContain('data-command="go"');
    expect(html).not.toContain('data-abandon');
  });

  it('po drugim falstarcie gracz jest w obsadzie jako wykluczony', () => {
    const t = playUntil(thirteenth(), 3);
    expect(tournamentHtml(t)).not.toContain('wykluczony');
    t.falseStarts = 2;
    expect(tournamentHtml(t, true)).toContain('wykluczony');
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
