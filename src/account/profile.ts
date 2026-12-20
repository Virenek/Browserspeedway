import { ENTRANTS, PLAYER } from '../competition/riders';
import { RIDERS, type Pattern, type Suit } from '../ui/riders';

export interface Profile {
  nick: string;
  country: string | null;
  suit: Suit;
}

export const PATTERNS: [Pattern, string][] = [
  ['chevron', 'Strzała'],
  ['sleeves', 'Rękawy'],
  ['halves', 'Połówki'],
  ['stripes', 'Pasy'],
];

/** To samo pilnuje baza; tu po to, żeby powiedzieć o błędzie przed wysłaniem. */
export const NICK = /^[A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż_.-][A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż _.-]{1,14}[A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż_.-]$/;

const GUEST = { suit: { ...RIDERS[0]!.suit }, rider: RIDERS[0]!.name, entrant: ENTRANTS[PLAYER]!.name };
export const DEFAULT_SUIT: Suit = GUEST.suit;

/**
 * Kevlar i nick gracza (motocykl 0 w biegu, zawodnik 0 w turnieju). Sam wygląd: symulacja ich nie widzi.
 * Zmienia obiekty w miejscu, bo obsady biegów trzymają do nich odwołania.
 */
export function applyProfile(p: Profile | null) {
  Object.assign(RIDERS[0]!.suit, p?.suit ?? GUEST.suit);
  RIDERS[0]!.name = p?.nick ?? GUEST.rider;
  ENTRANTS[PLAYER]!.name = p?.nick ?? GUEST.entrant;
}
