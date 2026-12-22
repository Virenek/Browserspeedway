/**
 * Animacja zderzenia. Symulacja mówi tylko, że motocykl się zachwiał; jak to wygląda,
 * liczy się tutaj: tłumione sprężyny dla motocykla, tułowia i kierownicy.
 */
import { wrapAngle } from '../sim/math';
import type { Bike } from '../sim/types';

interface Spring {
  x: number;
  v: number;
}

export interface Jolt {
  roll: Spring; // przechył motocykla; + w prawo
  sway: Spring; // tułów względem motocykla; + w prawo
  steer: Spring; // szarpnięcie kierownicą; + w lewo
  yaw: number; // ile obrotu osi z symulacji jeszcze nie pokazaliśmy
  wobble: number; // z poprzedniej klatki, żeby wyłapać nowy kontakt
  slip: number; // z poprzedniej klatki: w którą stronę symulacja obróci oś
}

const still = (): Spring => ({ x: 0, v: 0 });
export const createJolt = (): Jolt => ({ roll: still(), sway: still(), steer: still(), yaw: 0, wobble: 0, slip: 0 });

// częstotliwość [Hz] i tłumienie; wychylenie przy najsłabszym i najmocniejszym kontakcie [rad]
const SPRINGS = {
  roll: { hz: 1.9, damping: 0.28, weak: 0.08, strong: 0.27 },
  sway: { hz: 1.6, damping: 0.32, weak: 0.1, strong: 0.34 },
  steer: { hz: 3.6, damping: 0.3, weak: 0.06, strong: 0.22 },
};
const YAW_TIME = 0.06; // s, w tym tempie oś dogania symulację

/** Impuls prędkości, po którym sprężyna dojdzie do zadanego wychylenia. */
function kick(spring: Spring, k: { hz: number; damping: number; weak: number; strong: number }, side: number, force: number) {
  const z = k.damping;
  const reach = Math.exp((-z / Math.sqrt(1 - z * z)) * Math.acos(z));
  spring.v += (side * (k.weak + (k.strong - k.weak) * force) * 2 * Math.PI * k.hz) / reach;
}

function step(spring: Spring, k: { hz: number; damping: number }, dt: number) {
  const w = 2 * Math.PI * k.hz;
  // małe kroki, bo przy gubionych klatkach jeden duży by sprężynę rozbujał
  const n = Math.ceil(dt * 240);
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    spring.v += (-w * w * spring.x - 2 * k.damping * w * spring.v) * h;
    spring.x += spring.v * h;
  }
}

/**
 * Po której stronie nastąpił kontakt: +1 z prawej, −1 z lewej. Banda jest na zewnątrz toru,
 * a jedzie się w lewo, więc zawsze z prawej; rywala szukamy najbliższego.
 */
export function hitSide(b: Bike, others: Bike[]): number {
  if (b.hitFence) return 1;
  let side = 1;
  let best = Infinity;
  for (const o of others) {
    if (o === b) continue;
    const dx = o.x - b.x;
    const dy = o.y - b.y;
    const d = dx * dx + dy * dy;
    if (d >= best) continue;
    best = d;
    side = Math.sign(dx * Math.sin(b.heading) - dy * Math.cos(b.heading)) || 1;
  }
  return side;
}

/** Jedna klatka. `wobbleKick` to obrót osi przy najmocniejszym zachwianiu (z configu). */
export function updateJolt(j: Jolt, b: Bike, others: Bike[], wobbleKick: number, dt: number) {
  if (b.fallen) {
    Object.assign(j, createJolt());
    return;
  }
  if (b.wobble > j.wobble) {
    const side = hitSide(b, others);
    kick(j.roll, SPRINGS.roll, -side, b.shake); // odpycha od rywala
    kick(j.sway, SPRINGS.sway, side, b.shake); // tułów zostaje z tyłu
    kick(j.steer, SPRINGS.steer, side, b.shake); // przednie koło w stronę, w którą leci motocykl
    j.yaw = wrapAngle(j.yaw + Math.sign(j.slip || 1) * wobbleKick * b.shake);
  }
  j.wobble = b.wobble;
  j.slip = b.slip;
  step(j.roll, SPRINGS.roll, dt);
  step(j.sway, SPRINGS.sway, dt);
  step(j.steer, SPRINGS.steer, dt);
  j.yaw *= Math.exp(-dt / YAW_TIME);
}
