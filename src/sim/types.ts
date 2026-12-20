/** Abstrakcyjne wejście: z klawiatury, dotyku albo AI. */
export interface Input {
  throttle: number; // 0..1
  steer: number; // -1 = w lewo, 1 = w prawo
}

export interface Bike {
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number; // oś motocykla, rad, CCW
  yawRate: number;
  /** głębokość skrętu: rośnie, gdy strzałka jest wciśnięta */
  turn: number; // -1..1, dodatnie = w lewo
  throttle: number;
  slip: number; // kąt: kierunek ruchu − oś motocykla
  lean: number; // dodatnie = w lewo
  overSlip: number; // czas spędzony ponad progiem uślizgu
  fallen: boolean;
  /** mnożnik przyczepności opon; rywale na najwyższym poziomie mają lepsze */
  grip: number;
  wobble: number; // s do końca zachwiania po kontakcie
  shake: number; // siła ostatniego zachwiania, 0..1
  hitFence: boolean; // ostatnie zachwianie było od bandy
  scrape: number; // s, przez które widać jeszcze otarcie o bandę
  pushed: number; // s od kontaktu z rywalem, w których wyjazd za linię jest wybaczony
  excluded: boolean; // przekroczona wewnętrzna linia
  /** następny punkt kontrolny: 0 = linia start/meta */
  nextGate: number;
  lapTimes: number[];
  finishTime: number | null; // czas biegu od pójścia taśmy
  /** przejechany dystans wzdłuż toru, do ustalania pozycji */
  distance: number;
}

/** Charakter i pamięć przeciwnika; część stanu, więc bieg jest odtwarzalny. */
/** Stałe cechy zawodnika; bez nich charakter jest losowany na bieg. */
export interface Traits {
  lane: number;
  aggression: number;
  startSkill: number;
  /** mnożnik przyczepności */
  speed: number;
}

export interface Driver {
  lane: number; // ulubiony tor jazdy: metry od krawężnika
  aggression: number; // 0..1
  startSkill: number; // 0..1
  reaction: number; // s po pójściu taśmy
  wander: number; // bieżące odchylenie od linii
  steer: number; // ostatnia decyzja
  gas: number; // 1 = pełny gaz poziomu, mniej gdy przed nim kłopot
  nextThink: number;
}

export type Phase = 'ready' | 'set' | 'racing' | 'falseStart' | 'finished';

export interface State {
  time: number;
  step: number;
  rng: number;
  phase: Phase;
  tapeUpAt: number;
  /** kto popełnił falstart */
  offender: number | null;
  bikes: Bike[];
  /** null = zawodnik sterowany z zewnątrz (gracz) */
  drivers: (Driver | null)[];
}
