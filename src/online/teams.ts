/**
 * Mecz drużynowy 2 na 2 bez sieci i DOM. „Pozycja” to stałe miejsce w meczu: 0 i 1 to pierwsza drużyna
 * (kaski czerwony i niebieski), 2 i 3 druga (biały i żółty). Numer motocykla w symulacji jest inny,
 * bo rollback wymaga, żeby ludzie byli pierwsi.
 */
import type { Member } from './room';

export const HEATS = 4;
export const TEAM_NAMES = ['Czerwono-niebiescy', 'Biało-żółci'];
const POINTS = [3, 2, 1, 0];
/** Kolejność zapełniania wolnych miejsc: na przemian do obu drużyn. */
const FILL = [0, 2, 1, 3];

/** id gracza na każdej pozycji; null = bot */
export type Seats = (string | null)[];

export interface MatchScore {
  /** ile biegów rozegrano */
  heat: number;
  score: [number, number];
  /** punkty zawodników na pozycjach */
  points: number[];
}

export const teamOf = (position: number) => (position < 2 ? 0 : 1);

/** Zachowuje ustawione miejsca, zwalnia po nieobecnych, nowych sadza na wolnych. */
export function arrange(members: Member[], saved: Seats): Seats {
  const present = new Set(members.map((m) => m.id));
  const seats: Seats = [0, 1, 2, 3].map((i) => (saved[i] && present.has(saved[i]!) ? saved[i]! : null));
  const fresh = members
    .filter((m) => !seats.includes(m.id))
    .sort((a, b) => Number(b.host) - Number(a.host) || a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
  for (const m of fresh) {
    const free = FILL.find((i) => seats[i] === null);
    if (free === undefined) break;
    seats[free] = m.id;
  }
  return seats;
}

export function swap(seats: Seats, a: number, b: number): Seats {
  const next = [...seats];
  [next[a], next[b]] = [next[b]!, next[a]!];
  return next;
}

export function move(seats: Seats, id: string, to: number): Seats {
  const from = seats.indexOf(id);
  return from < 0 || seats[to] !== null ? seats : swap(seats, from, to);
}

/** Pozycja każdego motocykla: gospodarz, pozostali ludzie, boty. */
export function bikePositions(seats: Seats, host: string) {
  const rank = (p: number) => (seats[p] === host ? 0 : seats[p] ? 1 : 2);
  return [0, 1, 2, 3].sort((a, b) => rank(a) - rank(b) || a - b);
}

/** Pole startowe (0 przy krawężniku): w czterech biegach każdy ma każde, drużyny na przemian. */
export function fieldFor(heat: number, position: number) {
  return [[0, 2, 1, 3], [1, 3, 0, 2], [2, 0, 3, 1], [3, 1, 2, 0]][heat % HEATS]![position]!;
}

export const emptyMatch = (): MatchScore => ({ heat: 0, score: [0, 0], points: [0, 0, 0, 0] });

/** `places`: motocykle od pierwszego; `finished[i]`: czy motocykl i ma miejsce (dojechał albo zaliczył mu je sędzia). */
export function addHeat(match: MatchScore, result: { places: number[]; finished: boolean[]; positions: number[] }): MatchScore {
  const next: MatchScore = { heat: match.heat + 1, score: [...match.score], points: [...match.points] };
  result.places.forEach((bike, place) => {
    if (!result.finished[bike]) return;
    const position = result.positions[bike]!;
    next.points[position]! += POINTS[place]!;
    next.score[teamOf(position)]! += POINTS[place]!;
  });
  return next;
}

export const isOver = (m: MatchScore) => m.heat >= HEATS;
/** Składów nie zmienia się w trakcie meczu. */
export const isLocked = (m: MatchScore) => m.heat > 0 && !isOver(m);
