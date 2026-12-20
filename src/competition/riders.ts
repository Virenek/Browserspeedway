import type { Traits } from '../sim/types';
import { RIDERS, type Pattern, type Suit } from '../ui/riders';

export interface Entrant {
  name: string;
  suit: Suit;
  /** charakter zawodnika; gracz go nie ma */
  traits?: Traits;
}

const bot = (
  name: string,
  main: string,
  accent: string,
  pattern: Pattern,
  number: number,
  [lane, aggression, startSkill, speed]: [number, number, number, number],
): Entrant => ({ name, suit: { main, accent, pattern, number }, traits: { lane, aggression, startSkill, speed } });

/** Zawodnik 0 to gracz. Nazwiska rywali są zmyślone; `speed` mnoży przyczepność. */
export const ENTRANTS: Entrant[] = [
  { name: 'Gracz', suit: RIDERS[0]!.suit },
  bot('Adamczyk', '#17181c', '#f07800', 'sleeves', 12, [2.4, 0.8, 0.9, 1.04]),
  bot('Borowik', '#0f6b4f', '#f2f2f2', 'halves', 3, [4.5, 0.4, 0.7, 1.03]),
  bot('Cichoń', '#6b1f7a', '#21c4c4', 'stripes', 21, [3.0, 0.9, 0.5, 1.03]),
  bot('Dudek-Lis', '#b3122e', '#ffd23f', 'chevron', 44, [6.0, 0.6, 0.8, 1.02]),
  bot('Frankowski', '#0b4f9c', '#ffffff', 'stripes', 9, [2.2, 0.3, 0.6, 1.01]),
  bot('Gajewski', '#202020', '#9be01f', 'chevron', 15, [3.8, 0.7, 0.4, 1.01]),
  bot('Hajduk', '#e8e8e8', '#b3122e', 'sleeves', 28, [5.2, 0.2, 0.9, 1]),
  bot('Iwanicki', '#123c2b', '#f5c400', 'halves', 33, [2.8, 0.5, 0.5, 1]),
  bot('Jurczak', '#7a3b00', '#f2f2f2', 'sleeves', 51, [4.0, 0.8, 0.3, 0.99]),
  bot('Kordas', '#005f73', '#ee9b00', 'halves', 6, [6.5, 0.4, 0.6, 0.99]),
  bot('Lipski', '#3a0ca3', '#f72585', 'chevron', 18, [3.3, 0.6, 0.7, 0.98]),
  bot('Michalak', '#22333b', '#eae0d5', 'stripes', 72, [5.0, 0.3, 0.4, 0.98]),
  bot('Nowacki', '#9d0208', '#ffffff', 'halves', 24, [2.5, 0.2, 0.8, 0.97]),
  bot('Orzech', '#386641', '#f2e8cf', 'sleeves', 90, [4.8, 0.7, 0.2, 0.97]),
  bot('Pawlicz', '#1d3557', '#e63946', 'stripes', 41, [3.6, 0.5, 0.5, 0.96]),
];

export const PLAYER = 0;
