/** Protokół między grą a przekaźnikiem (`relay/worker.ts`). Bez sieci i DOM, wspólny dla obu stron. */
import { MAX_SEATS, MIN_SEATS, type Member, type PublicRoom, type Settings } from './room';
import { emptyMatch, type MatchScore } from './teams';

/** Dane gracza w pokoju. Ustawienia liczą się tylko od gospodarza. */
export interface Meta extends Member, Settings {}

/** Pierwszy znak ramki. Resztę wiadomości przekaźnik podaje dalej bez czytania. */
export const MESSAGE = '>';
/** Do serwera: moje dane. Od serwera: lista wszystkich w pokoju albo lista publicznych pokoi. */
export const LIST = '=';
/** Na to serwer odpowiada sam, bez budzenia pokoju; po ciszy poznaje zerwane połączenia. */
export const PING = 'ping';
export const PONG = 'pong';

/** Najdłuższa ramka od gracza (znaki). Paczka wejść ma ok. 100–600. */
export const MAX_FRAME = 8192;
/** Serwer zamyka z tym kodem, gdy ponowne łączenie nie ma sensu (np. pokój ma już gospodarza). */
export const REFUSED = 4003;

const int = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;

function score(raw: any): MatchScore {
  const numbers = (list: unknown, length: number) =>
    Array.isArray(list) && list.length === length && list.every((n) => int(n, 0, 99) !== null);
  return raw && int(raw.heat, 0, 99) !== null && numbers(raw.score, 2) && numbers(raw.points, 4)
    ? { heat: raw.heat, score: [raw.score[0], raw.score[1]], points: [...raw.points] }
    : emptyMatch();
}

/**
 * Dane gracza przepisane pole po polu, bo trafiają na ekrany innych. `id` pochodzi z połączenia, a nie z treści,
 * więc nikt nie podszyje się pod innego. null: danych nie da się użyć.
 */
export function readMeta(text: string, id: string): Meta | null {
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || typeof raw.nick !== 'string') return null;
  const track = int(raw.track, 0, 99);
  const level = int(raw.level, 0, 9);
  const max = int(raw.max, MIN_SEATS, MAX_SEATS);
  if (track === null || level === null || max === null || typeof raw.joinedAt !== 'number') return null;
  return {
    id,
    nick: raw.nick.slice(0, 16),
    joinedAt: raw.joinedAt,
    host: raw.host === true,
    track,
    level,
    max,
    public: raw.public === true,
    mode: raw.mode === 'mecz' ? 'mecz' : 'bieg',
    seats: Array.isArray(raw.seats)
      ? raw.seats.slice(0, MAX_SEATS).map((s: unknown) => (typeof s === 'string' ? s.slice(0, 36) : null))
      : [],
    match: score(raw.match),
  };
}

/** Wpis na listę publicznych pokoi; null, gdy pokoju nie ma na niej pokazywać. */
export function advert(code: string, metas: Meta[]): PublicRoom | null {
  const host = metas.find((m) => m.host);
  return host?.public && metas.length < host.max
    ? { code, host: host.nick, track: host.track, level: host.level, max: host.max, taken: metas.length, mode: host.mode }
    : null;
}
