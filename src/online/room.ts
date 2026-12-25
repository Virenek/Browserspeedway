/** Logika pokoju bez sieci i DOM: kod, członkowie i miejsca na starcie. */

import type { MatchScore, Seats } from './teams';

export type Mode = 'bieg' | 'mecz';

/** Bez I, L, O, 0 i 1, żeby kodu nie dało się pomylić przy dyktowaniu. */
export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;
export const MIN_SEATS = 2;
export const MAX_SEATS = 4;

export function makeCode(random: () => number = Math.random) {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return code;
}

/** Kod wpisany przez gracza: wielkość liter, spacje i myślniki nie mają znaczenia. */
export function parseCode(input: string) {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

export interface Member {
  /** stały, dopóki jesteśmy w pokoju, także po zerwaniu połączenia */
  id: string;
  nick: string;
  joinedAt: number;
  host: boolean;
}

/**
 * Numer wersji symulacji jedzie w identyfikatorze gracza: to UUID w odmianie 8 (miejsce na własne dane), a w nim trzy
 * cyfry szesnastkowe numeru. Przekaźnik przepisuje dane gracza pole po polu i nowe pole by zgubił, a identyfikator
 * podaje wszystkim już w pierwszej liście. Karty sprzed tej zmiany mają zwykły, losowy UUID w odmianie 4.
 */
export const playerId = (uuid: string, sim: number) =>
  `${uuid.slice(0, 14)}8${sim.toString(16).padStart(3, '0')}${uuid.slice(18)}`;

/** Wersja symulacji gracza; 0: karta tak stara, że nie podaje numeru. */
export const simOf = (id: string) => (id[14] === '8' ? parseInt(id.slice(15, 18), 16) : 0);

/** Razem jadą tylko gracze z wersją gospodarza: każda przeglądarka liczy bieg sama, a inna wersja policzyłaby inny. */
export function splitByVersion<T extends Pick<Member, 'id' | 'host'>>(list: T[], own: number) {
  const host = list.find((m) => m.host);
  const sim = host ? simOf(host.id) : own;
  return { members: list.filter((m) => simOf(m.id) === sim), others: list.filter((m) => simOf(m.id) !== sim) };
}

/**
 * Kto ma odświeżyć grę. Goście dopiero po gospodarzu: odświeżenie to wyjście i powrót, a pokoju bez gospodarza
 * nie znajdą.
 */
export type Update = 'me' | 'host' | 'others' | null;

export function whoUpdates(list: Pick<Member, 'id' | 'host'>[], me: string): Update {
  const host = list.find((m) => m.host);
  if (!host) return null;
  const sim = simOf(host.id);
  if (list.some((m) => simOf(m.id) > sim)) return host.id === me ? 'me' : 'host';
  if (simOf(me) < sim) return 'me';
  return list.some((m) => simOf(m.id) < sim) ? 'others' : null;
}

/** Ustawia gospodarz; pozostali je tylko widzą. */
export interface Settings {
  track: number;
  level: number;
  /** ile pól zajmuje wyścig (gracze i boty razem) */
  max: number;
  /** widoczny na liście pokoi; prywatny wchodzi się tylko kodem */
  public: boolean;
  mode: Mode;
  /** mecz drużynowy: gracz na każdej pozycji i dotychczasowy wynik */
  seats: Seats;
  match: MatchScore;
}

/** Wpis na liście publicznych pokoi. */
export interface PublicRoom {
  code: string;
  host: string;
  track: number;
  level: number;
  max: number;
  taken: number;
  mode?: Mode;
}

export interface Seat {
  kind: 'player' | 'bot';
  nick: string;
  id?: string;
}

/** Gospodarz ma pole pierwsze, reszta według czasu dołączenia. Kto się nie zmieścił, czeka. */
export function seatsFor(members: Member[], max: number) {
  const size = Math.min(MAX_SEATS, Math.max(MIN_SEATS, max || 0));
  const sorted = [...members].sort(
    (a, b) => Number(b.host) - Number(a.host) || a.joinedAt - b.joinedAt || a.id.localeCompare(b.id),
  );
  const seats: Seat[] = sorted.slice(0, size).map((m) => ({ kind: 'player', nick: m.nick, id: m.id }));
  while (seats.length < size) seats.push({ kind: 'bot', nick: 'Bot' });
  return { seats, waiting: sorted.slice(size) };
}
