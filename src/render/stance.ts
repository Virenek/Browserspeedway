/**
 * Sylwetka w czasie jazdy, tylko dla oka: jak głęboko leży motocykl, gdzie jest tułów, noga
 * i wzrok zawodnika. Wzorem są nagrania z zawodów. Fizyka o tym nie wie: jej pochylenie to
 * równowaga sił (w łuku stale ok. 60°), a prawdziwy motocykl w uślizgu leży płycej, bo
 * podpiera go odsypany materiał, i zależy to od tego, jak bardzo jest złożony w uślizg.
 */
import type { Config } from '../sim/config';
import { rad } from '../sim/math';
import { locate } from '../sim/track';
import type { Bike } from '../sim/types';
import type { Posture } from './rider';

interface Spring {
  x: number;
  v: number;
}

/** Stałe nawyki zawodnika: każdy siedzi trochę inaczej, ale zawsze tak samo jak on. */
interface Style {
  lean: number;
  hang: number;
  tuck: number;
  elbow: number;
  leg: number;
  gaze: number;
  phase: number;
}

export interface Stance {
  style: Style;
  /** pochylenie motocykla [rad], + w lewo */
  lean: Spring;
  /** tułów pochylony względem motocykla do środka łuku [rad] */
  hang: Spring;
  /** tułów w przód (+) albo odchylony na wyprostowanych rękach (−) [rad] */
  tuck: Spring;
  /** wzrok względem osi motocykla [rad], + w lewo */
  gaze: Spring;
  /** uniesienie przodu przy mocnym gazie na wyjściu [rad] */
  pitch: Spring;
  /** praca kierownicą wokół kierunku jazdy (-1..1), + w lewo */
  bars: Spring;
  /** 0–1: lewa noga zdjęta z podnóżka i prowadzona po torze */
  leg: number;
  /** 0 na prostej, 1 w pełnym łuku */
  deep: number;
  /** 0–1: jak wysoko jest prawy łokieć */
  elbow: number;
  /** drgania na nierównościach: kierownica [rad] i biodra [m] */
  shiver: number;
  bob: number;
  /** uślizg, o jaki tył jest zarzucony wokół przedniego koła [rad] */
  swing: number;
  /** przejechana droga, z niej biorą się nierówności [m] */
  way: number;
}

const still = (): Spring => ({ x: 0, v: 0 });

/** Liczba 0–1 z nazwy zawodnika i numeru cechy: ten sam zawodnik ma zawsze ten sam styl. */
function trait(name: string, n: number) {
  let h = 2166136261 ^ (n * 16777619);
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export function createStance(name = ''): Stance {
  const between = (n: number, from: number, to: number) => from + (to - from) * (name ? trait(name, n) : 0.5);
  return {
    style: {
      lean: between(1, 0.86, 1.12),
      hang: between(2, 0.38, 0.66),
      tuck: between(3, -0.13, 0.13),
      elbow: between(4, 0.35, 1.1),
      leg: between(5, 0.7, 1.12),
      gaze: between(6, 0.18, 0.46),
      phase: between(7, 0, 50),
    },
    lean: still(), hang: still(), tuck: still(), gaze: still(), pitch: still(), bars: still(),
    leg: 0, deep: 0, elbow: 0, shiver: 0, bob: 0, swing: 0, way: 0,
  };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ramp = (v: number, from: number, to: number) => {
  const x = clamp((v - from) / (to - from), 0, 1);
  return x * x * (3 - 2 * x);
};

// częstotliwość [Hz] i tłumienie: motocykl nadąża za fizyką, a tułów jest od niego wolniejszy
const SPRINGS = {
  lean: { hz: 3.2, damping: 0.9 },
  bars: { hz: 1.6, damping: 1 },
  hang: { hz: 1.05, damping: 0.8 },
  tuck: { hz: 0.9, damping: 0.85 },
  gaze: { hz: 1.7, damping: 1 },
  pitch: { hz: 1.6, damping: 0.6 },
  fall: { hz: 2.2, damping: 0.75 },
};

function follow(s: Spring, target: number, k: { hz: number; damping: number }, dt: number) {
  const w = 2 * Math.PI * k.hz;
  // małe kroki, żeby sprężyna nie rozbiegła się przy rwącym obrazie
  for (let left = Math.min(dt, 0.25); left > 0; left -= 0.008) {
    const h = Math.min(left, 0.008);
    s.v += (w * w * (target - s.x) - 2 * k.damping * w * s.v) * h;
    s.x += s.v * h;
  }
}

/** Oś obrotu w uślizgu leży tyle przed środkiem motocykla, tuż za przednim kołem [m]. */
export const PIVOT = 0.55;

const END = 1; // od środka motocykla do skraju koła [m]
const TOP = 0.9; // wysokość kierownicy: tyle leżący motocykl zajmuje w bok [m]

/**
 * Gdzie narysować środek motocykla. Punkt z fizyki jedzie po torze jazdy, a oś obrotu leży przy
 * przednim kole, więc w uślizgu na zewnątrz wychodzi sam tył. Przy bandzie motocykl opiera się
 * o nią kołem, zamiast przez nią przechodzić.
 */
export function placeBike(s: Stance, x: number, y: number, heading: number, cfg: Config) {
  const course = heading + s.swing;
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const at = { x: x + PIVOT * (Math.cos(course) - fx), y: y + PIVOT * (Math.sin(course) - fy) };
  const side = TOP * Math.sin(s.lean.x);
  const { nx, ny, width } = locate(cfg, at.x, at.y);
  let over = 0;
  for (const [ahead, left] of [[-END, 0], [END, 0], [0, side]] as const) {
    const edge = locate(cfg, at.x + fx * ahead - fy * left, at.y + fy * ahead + fx * left);
    over = Math.max(over, edge.offset + 0.1 - width);
  }
  return { x: at.x - nx * over, y: at.y - ny * over };
}

/** Ułożenie zawodnika dla modelu. */
export const postureOf = (s: Stance): Posture => ({
  lean: s.lean.x, deep: s.deep, hang: s.hang.x, tuck: s.tuck.x, gaze: s.gaze.x,
  leg: s.leg, stride: s.style.leg, elbow: s.elbow, bob: s.bob,
});

/** Pochylenie w lewo: `into` 0–1 to samo wejście w łuk, a uślizg [rad] kładzie motocykl głębiej. */
const lying = (into: number, slide: number) => 0.38 * Math.min(1, into) + 0.34 * clamp(slide, 0, rad(50));
const FULL_SLIDE = rad(62); // uślizg przy pełnym skręcie, jak handling.maxSlipDeg

/** Pochylenie z samej jazdy; w prawo motocykl kładzie się płycej. */
function leanTarget(b: Pick<Bike, 'lean' | 'slip' | 'overSlip'>) {
  if (b.lean <= 0) return Math.max(-0.42, b.lean * 0.45);
  // na granicy upadku motocykl kładzie się jeszcze niżej
  return lying(b.lean, -b.slip) + 0.9 * b.overSlip;
}

/**
 * Zawodnik kładzie motocykl, zanim ten wejdzie w uślizg, i tak samo go podnosi: większość pochylenia
 * bierze się z zadanego skrętu, a reszta z tego, jak motocykl naprawdę jedzie. W stałym łuku w lewo to to samo.
 */
function promptLean(b: Pick<Bike, 'lean' | 'slip' | 'tilt' | 'turn' | 'overSlip'>, speed: number) {
  const turn = (b.tilt + 0.15 * (b.turn - b.tilt)) * ramp(speed, 5, 12);
  const asked = turn > 0 ? lying(2 * turn, turn * FULL_SLIDE) : 0.95 * turn;
  return 0.3 * leanTarget(b) + 0.7 * (asked + 0.9 * b.overSlip);
}

/** Jedna klatka. */
export function updateStance(
  s: Stance,
  b: Pick<Bike, 'lean' | 'slip' | 'turn' | 'throttle' | 'overSlip' | 'fallen' | 'vx' | 'vy' | 'front' | 'tilt'>,
  dt: number,
) {
  if (b.fallen) {
    // motocykl kładzie się na bok, zamiast w jednej klatce znaleźć się na ziemi
    follow(s.lean, rad(85) * Math.sign(b.turn || 1), SPRINGS.fall, dt);
    s.pitch = still();
    s.shiver = s.bob = 0;
    return;
  }
  const speed = Math.hypot(b.vx, b.vy);
  const moving = ramp(speed, 3, 12);
  const slide = clamp(-b.slip, 0, rad(50));
  // wygładzone, bo zderzenie zmienia kierunek jazdy w jednym kroku; prawie stojący nie ma uślizgu
  s.swing += (b.slip * ramp(speed, 1, 5) - s.swing) * (1 - Math.exp(-14 * dt));
  const target = promptLean(b, speed) * (b.lean > 0 ? s.style.lean : 1);
  follow(s.lean, target, SPRINGS.lean, dt);
  follow(s.bars, b.front, SPRINGS.bars, dt);
  s.deep = ramp(s.lean.x, 0.1, 0.42);

  // zawodnik rusza pierwszy, a motocykl zaraz za nim; `tilt` zamiast `turn`, żeby stukanie nie pompowało nogą
  const into = moving * ramp(b.tilt, 0.08, 0.45);
  const want = Math.max(into, 0.9 * ramp(target, 0.18, 0.44));
  // w łuku stale pracuje ciałem, a nie zastyga w jednej pozie
  const w = s.way + s.style.phase;
  const work = 0.6 * Math.sin(w * 0.11) + 0.4 * Math.sin(w * 0.27 + 1);
  follow(s.hang, (s.style.hang + 0.07 * work) * want, SPRINGS.hang, dt);
  // noga schodzi szybko, a wraca na podnóżek dopiero, gdy motocykl już wstał
  s.leg += (want - s.leg) * (1 - Math.exp(-(want > s.leg ? 9 : 3.2) * dt));
  s.elbow = s.deep * (s.style.elbow + 0.1 * work);

  // na prostej skulony za kierownicą, w łuku odchylony, na wyjściu z gazem ciężar idzie w przód
  const exit = Math.max(0, s.deep - want) * b.throttle;
  const straight = (1 - want) * ramp(speed, 14, 28) * (0.3 + 0.7 * b.throttle);
  follow(s.tuck, (0.2 + s.style.tuck) * straight + (0.04 + s.style.tuck - 0.06 * work) * want + 0.22 * exit, SPRINGS.tuck, dt);
  follow(s.pitch, 0.05 * exit + 0.012 * b.throttle * s.deep, SPRINGS.pitch, dt);

  // patrzy tam, gdzie jedzie, i trochę w głąb łuku, a nie wzdłuż motocykla
  follow(s.gaze, clamp(b.slip, -0.9, 0.5) * 0.85 * moving + s.style.gaze * want * ramp(slide, 0, 0.3), SPRINGS.gaze, dt);

  s.way += speed * dt;
  const rough = moving * (0.55 + 0.45 * s.deep);
  s.shiver = 0.016 * rough * (Math.sin(w * 2.9) + 0.6 * Math.sin(w * 4.7 + 1));
  s.bob = 0.006 * rough * (Math.sin(w * 1.7) + 0.5 * Math.sin(w * 3.1 + 2));
}
