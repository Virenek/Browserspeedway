/** Turniej indywidualny: 20 biegów, baraż i finał. Czyste funkcje, bez DOM i symulacji. */
import { nextRandom } from '../sim/rng';
import type { Referee } from '../sim/types';
import { PROGRAM } from './program';
import { ENTRANTS, PLAYER } from './riders';

export const MAIN_HEATS = PROGRAM.length;
const BARRAGE = MAIN_HEATS;
const FINAL = MAIN_HEATS + 1;

export type Status = 'finished' | 'placed' | 'fallen' | 'excluded' | 'unfinished';

export interface Entry {
  rider: number; // indeks w ENTRANTS
  gate: number; // 0 przy krawężniku
  status: Status;
  time: number | null;
  points: number;
}

/** Wynik biegu w kolejności na mecie. */
export type Result = Entry[];

export interface Tournament {
  version: 1;
  seed: number;
  level: number;
  track: number;
  /** numer startowy → zawodnik */
  numbers: number[];
  results: Result[];
  /** falstarty gracza w biegu, który teraz trwa */
  falseStarts: number;
  /** wykorzystana jedyna w turnieju powtórka po własnym upadku */
  rerunUsed?: boolean;
  /** sędzia przerwał bieg, który teraz trwa: ile razy i na jakich zasadach jedzie się powtórkę */
  stopped?: { times: number; referee: Referee };
}

export interface Heat {
  index: number;
  title: string;
  /** zawodnicy w kolejności pól startowych */
  riders: number[];
}

export function createTournament(seed: number, level: number, track: number): Tournament {
  const draw = { rng: seed | 0 };
  const numbers = ENTRANTS.map((_, i) => i);
  for (let i = numbers.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(draw) * (i + 1));
    [numbers[i], numbers[j]] = [numbers[j]!, numbers[i]!];
  }
  return { version: 1, seed, level, track, numbers, results: [], falseStarts: 0 };
}

export interface Row {
  rider: number;
  points: number;
  /** punkty w kolejnych startach rundy zasadniczej */
  heats: number[];
}

/** Tabela po rundzie zasadniczej: punkty, potem 1., 2. i 3. miejsca, bezpośredni bieg, numer startowy. */
export function table(t: Tournament): Row[] {
  const main = t.results.slice(0, MAIN_HEATS);
  const rows = t.numbers.map((rider) => {
    const heats = main.flatMap((r) => r.filter((e) => e.rider === rider).map((e) => e.points));
    return { rider, heats, points: heats.reduce((a, b) => a + b, 0) };
  });
  const places = (row: Row, points: number) => row.heats.filter((p) => p === points).length;
  const direct = (a: number, b: number) => {
    const met = main.find((r) => r.some((e) => e.rider === a) && r.some((e) => e.rider === b));
    return met ? met.findIndex((e) => e.rider === a) - met.findIndex((e) => e.rider === b) : 0;
  };
  return rows.sort(
    (a, b) =>
      b.points - a.points ||
      places(b, 3) - places(a, 3) ||
      places(b, 2) - places(a, 2) ||
      places(b, 1) - places(a, 1) ||
      direct(a.rider, b.rider),
  );
}

/** Bieg numer `index`; null, gdy zależy od wyników, których jeszcze nie ma, albo nie istnieje. */
export function heatAt(t: Tournament, index: number): Heat | null {
  if (index < MAIN_HEATS) {
    return { index, title: `Bieg ${index + 1}`, riders: PROGRAM[index]!.map((n) => t.numbers[n]!) };
  }
  if (index === BARRAGE && t.results.length >= BARRAGE) {
    return { index, title: 'Baraż', riders: table(t).slice(2, 6).map((r) => r.rider) };
  }
  if (index === FINAL && t.results.length >= FINAL) {
    const direct = table(t).slice(0, 2).map((r) => r.rider);
    const through = t.results[BARRAGE]!.slice(0, 2).map((e) => e.rider);
    return { index, title: 'Finał', riders: [...direct, ...through] };
  }
  return null;
}

export const nextHeat = (t: Tournament) => heatAt(t, t.results.length);

export const playerRides = (heat: Heat) => heat.riders.includes(PLAYER);

/** Biegi rywali do najbliższego startu gracza. Wyniki jednych nie zmieniają drugich; baraż i finał dochodzą, gdy znana jest obsada. */
export function rivalHeats(t: Tournament): Heat[] {
  const heats: Heat[] = [];
  for (let i = t.results.length; ; i++) {
    const heat = heatAt(t, i);
    if (!heat || playerRides(heat)) return heats;
    heats.push(heat);
  }
}

export function record(t: Tournament, result: Result) {
  t.results.push(result);
  t.falseStarts = 0;
  delete t.stopped;
}

/** Sędzia przerwał bieg. Zapisuje się od razu, więc wyjście z gry nie przywraca wykluczonych. */
export function interrupt(t: Tournament, referee: Referee) {
  t.stopped = { times: (t.stopped?.times ?? 0) + 1, referee };
}

/** Klasyfikacja końcowa: finał, dwaj odpadli w barażu, reszta według tabeli. */
export function classification(t: Tournament): Row[] {
  const rows = table(t);
  const final = t.results[FINAL];
  if (!final) return rows;
  const order = [...final.map((e) => e.rider), ...t.results[BARRAGE]!.slice(2).map((e) => e.rider)];
  const rank = (row: Row) => {
    const i = order.indexOf(row.rider);
    return i < 0 ? order.length + rows.indexOf(row) : i;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

/** Zużywa powtórkę po upadku; false, gdy już jej nie ma. */
export function useRerun(t: Tournament) {
  if (t.rerunUsed) return false;
  t.rerunUsed = true;
  return true;
}
