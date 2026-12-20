export type Pattern = 'sleeves' | 'halves' | 'chevron' | 'stripes';

/** Kewlar należy do zawodnika; kolor kasku i plastronu to pole w biegu (`color`). */
export interface Suit {
  main: string;
  accent: string;
  pattern: Pattern;
  number: number;
}

export const RIDERS: { name: string; color: string; suit: Suit }[] = [
  { name: 'Czerwony (Ty)', color: '#d62828', suit: { main: '#1b2a5c', accent: '#e8e8e8', pattern: 'chevron', number: 7 } },
  { name: 'Niebieski', color: '#1d5fd1', suit: { main: '#17181c', accent: '#f07800', pattern: 'sleeves', number: 12 } },
  { name: 'Biały', color: '#f5f5f5', suit: { main: '#0f6b4f', accent: '#f2f2f2', pattern: 'halves', number: 3 } },
  { name: 'Żółty', color: '#f7d000', suit: { main: '#6b1f7a', accent: '#21c4c4', pattern: 'stripes', number: 21 } },
];

export const LEVELS = ['Łatwy', 'Średni', 'Trudny'];

export const dot = (i: number) => `<i class="dot" style="background:${RIDERS[i]!.color}"></i>`;
