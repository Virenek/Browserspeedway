/**
 * Ruszanie spod taśmy, tylko dla oka: przednie koło lekko wstaje, zawodnik kładzie się na
 * kierownicę, a nogi zostają z tyłu i dopiero po chwili wracają na podnóżki. Fizyka o tym nie wie.
 */
/** Noga w chwili ruszania. */
export interface Leg {
  /** 0–1: jak bardzo zeszła z podnóżka */
  k: number;
  /** dokąd sięga stopa: za biodro, nad tor i w bok [m] */
  back: number;
  height: number;
  out: number;
}

/** Jak ten zawodnik rusza tym razem; losowane przy każdym starcie, żeby nie ruszali jak jeden. */
interface Style {
  lift: number;
  crouch: number;
  legs: { delay: number; hold: number; most: number; back: number; height: number; out: number }[];
}

function draw(random: () => number): Style {
  const between = (from: number, to: number) => from + (to - from) * random();
  return {
    lift: between(0.65, 1.15),
    crouch: between(0.75, 1),
    // [lewa, prawa]
    legs: [0, 1].map(() => ({
      delay: between(0, 0.18),
      hold: between(0.45, 1.2),
      most: between(0.6, 1),
      back: between(0.18, 0.36),
      height: between(0.14, 0.26),
      out: between(0.26, 0.36),
    })),
  };
}

export interface Launch {
  /** uniesienie przodu [rad] */
  pitch: number;
  /** 0–1: złożenie tułowia do przodu */
  crouch: number;
  /** [lewa, prawa] */
  legs: [Leg, Leg];
  style: Style;
  /** s od ruszenia; -1 zanim zawodnik ruszy */
  t: number;
  /** stał pod taśmą i jeszcze nie ruszył */
  armed: boolean;
  speed: number; // prędkość kątowa pitch
}

const LIFT = 0.19; // rad przy pełnym gazie
const WAIT = 0.4; // lekkie pochylenie pod taśmą
const STIFF = 2 * Math.PI * 3; // Hz sprężyny przodu
const DAMP = 0.5;

const still = (): Leg => ({ k: 0, back: 0, height: 0, out: 0 });

export const createLaunch = (): Launch => ({
  pitch: 0, crouch: 0, legs: [still(), still()], style: draw(() => 0.5), t: -1, armed: false, speed: 0,
});

const ramp = (t: number, from: number, to: number) => {
  const x = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
};

export function updateLaunch(
  l: Launch,
  phase: string,
  bike: { throttle: number; fallen: boolean },
  dt: number,
  random: () => number = Math.random,
) {
  const waiting = phase === 'ready' || phase === 'set';
  if (bike.fallen || phase === 'falseStart') {
    Object.assign(l, createLaunch());
    return;
  }
  if (waiting) {
    l.armed = true;
    l.t = -1;
  } else if (l.armed && bike.throttle > 0.3) {
    l.armed = false;
    l.t = 0;
    l.style = draw(random);
  }
  const t = l.t;
  if (t >= 0) l.t += dt;
  const go = t < 0 ? 0 : 1;
  const crouch = go * l.style.crouch * ramp(t, 0, 0.25) * (1 - ramp(t, 1.2, 2));
  // kto jeszcze nie ruszył, leży na kierownicy i czeka
  const target = l.armed ? WAIT : Math.max(crouch, t >= 0 ? WAIT * (1 - ramp(t, 0, 0.25)) : 0);
  l.crouch += (target - l.crouch) * Math.min(1, 14 * dt);
  l.style.legs.forEach((s, i) => {
    const k = go * s.most * ramp(t, s.delay, s.delay + 0.35) * (1 - ramp(t, s.delay + s.hold, s.delay + s.hold + 0.6));
    Object.assign(l.legs[i]!, { k, back: s.back, height: s.height, out: s.out });
  });

  const lift = go * l.style.lift * LIFT * bike.throttle * ramp(t, 0, 0.2) * (1 - ramp(t, 0.55, 1.1));
  // krótkie kroki, żeby sprężyna nie rozbiegła się przy rwącym obrazie
  for (let left = Math.min(dt, 0.1); left > 0; left -= 0.01) {
    const h = Math.min(left, 0.01);
    l.speed += (STIFF * STIFF * (lift - l.pitch) - 2 * DAMP * STIFF * l.speed) * h;
    l.pitch += l.speed * h;
    // koło wraca na tor i lekko odbija
    if (l.pitch < 0) {
      l.pitch = 0;
      l.speed *= -0.25;
    }
  }
}
