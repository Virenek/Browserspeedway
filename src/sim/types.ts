/** Abstrakcyjne wejście: z klawiatury, dotyku albo AI. */
export interface Input {
  throttle: number; // 0..1
  steer: number; // -1 = w lewo, 1 = w prawo
}

/** Czym zawinił: najechał od tyłu, zjechał na jadącego obok, zajechał drogę. */
export type Fault = 'rear' | 'side' | 'cut' | 'pass';

/** Ostatni mocniejszy kontakt z rywalem; obiektu się nie zmienia, tylko podmienia. */
export interface Contact {
  by: number;
  /** czyja to wina; null = nie wiadomo */
  fault: number | null;
  how: Fault | null;
  /** prędkość zbliżania, m/s */
  force: number;
}

/** Upadek w ocenie sędziego. */
export interface Incident {
  rider: number;
  /** własny błąd, wina rywala albo kontakt bez jasnej winy */
  cause: 'own' | 'foul' | 'unclear';
  /** winny albo ten, z kim był kontakt */
  by: number | null;
  how: Fault | null;
}

/** Kto nie jedzie w powtórce i dlaczego; 'gone' = wyszedł z gry. */
export interface Out {
  bike: number;
  as: 'excluded' | 'fallen' | 'gone';
}

/** Zasady biegu dla sędziego; przechodzą z biegu do jego powtórki. */
export interface Referee {
  /** czy może jeszcze powtórzyć bieg bez wykluczania nikogo, gdy nie widać winnego */
  full: boolean;
  out: Out[];
}

/** Sędzia przerwał bieg: dlaczego i na jakich zasadach będzie powtórka. */
export interface Stop {
  /** s, czas symulacji */
  at: number;
  incident: Incident;
  rerun: Referee;
}

export interface Bike {
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number; // oś motocykla, rad, CCW
  yawRate: number;
  /** jak mocno trzyma przednie koło: część jego przyczepności, + ciągnie w lewo */
  front: number; // -1..1
  /** głębokość skrętu: rośnie, gdy strzałka jest wciśnięta */
  turn: number; // -1..1, dodatnie = w lewo
  /** jak długo strzałka jest trzymana w tę samą stronę [s] */
  held: number;
  /** jak mocno motocykl już leży: idzie za `turn`, a uślizg dopiero za nim */
  tilt: number; // -1..1, + w lewo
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
  gasOff: number; // s, przez które zawodnik po dotknięciu bandy trzyma zamknięty gaz
  scrape: number; // s, przez które widać jeszcze otarcie o bandę
  pushed: number; // s od kontaktu z rywalem, w których wyjazd za linię jest wybaczony
  excluded: boolean; // przekroczona wewnętrzna linia albo decyzja sędziego
  /** odległość od krawężnika uśredniona z ostatniej chwili: po niej widać, kto zjechał w bok */
  lane: number;
  /** `distance` uśrednione tak samo: po nim widać, kto przed chwilą był z tyłu */
  trail: number;
  /** nie bierze udziału w tej powtórce: motocykla nie ma na torze */
  absent: boolean;
  /** leży nie z własnej winy, więc zachowuje miejsce, które miał (0 = pierwsze) */
  placed: number | null;
  contact: Contact | null;
  contactLeft: number; // s, w których upadek jest jeszcze skutkiem tego kontaktu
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

export type Phase = 'ready' | 'set' | 'racing' | 'falseStart' | 'stopped' | 'finished';

export interface State {
  time: number;
  step: number;
  rng: number;
  phase: Phase;
  tapeUpAt: number;
  /** kto popełnił falstart */
  offender: number | null;
  bikes: Bike[];
  /** upadki w kolejności */
  incidents: Incident[];
  /** null = nikt nie sędziuje: upadki są opisane, ale o niczym nie decydują */
  referee: Referee | null;
  stop: Stop | null;
  /** null = zawodnik sterowany z zewnątrz (gracz) */
  drivers: (Driver | null)[];
}
