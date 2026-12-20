import type { Config } from './config';

export type Venue = 'classic' | 'motoarena' | 'rybnik' | 'leszno' | 'wroclaw';

/** Tory do wyboru: wymiary dla symulacji i nazwa scenerii dla rysowania. */
export const TRACKS: { name: string; desc: string; dims: Config['track'] }[] = [
  {
    name: 'Stadion klasyczny',
    desc: '400 m',
    dims: { venue: 'classic', straightLength: 80, radius: 38.2, straightWidth: 14, bendWidth: 20 },
  },
  {
    // wg miasta Toruń: 325 m, proste 62 m, łuki R31, szerokość 12 / 18 m
    // (R31 to krawężnik, linia pomiarowa biegnie 1 m dalej)
    name: 'Motoarena Toruń',
    desc: '325 m',
    dims: { venue: 'motoarena', straightLength: 62, radius: 32, straightWidth: 12, bendWidth: 18 },
  },
  // Długości z publikacji; proste i promienie dobrane tak, żeby się zgadzały (szacunek).
  {
    // szerokości: szacunek
    name: 'Rybnik',
    desc: '357 m',
    dims: { venue: 'rybnik', straightLength: 70, radius: 34.5, straightWidth: 12, bendWidth: 17 },
  },
  {
    // długość i szerokości wg leszno.pl
    name: 'Leszno',
    desc: '346 m',
    dims: { venue: 'leszno', straightLength: 72, radius: 32.1, straightWidth: 12, bendWidth: 18 },
  },
  {
    // szerokości: szacunek
    name: 'Wrocław',
    desc: '352 m',
    dims: { venue: 'wroclaw', straightLength: 74, radius: 32.5, straightWidth: 12, bendWidth: 17 },
  },
];

export function selectTrack(cfg: Config, index: number) {
  Object.assign(cfg.track, TRACKS[index]!.dims);
}
