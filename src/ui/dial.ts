import { engineRpm } from '../game/engine';
import { isOut, speedOf } from '../sim/bike';
import type { Bike, Phase } from '../sim/types';

/** Zegar w dole ekranu: duża tarcza to prędkość (km/h), mała obroty (x1000). */
export const SPEED = { max: 140, from: -130, to: 130 };
export const REVS = { max: 14, from: -90, to: 90 };
const RED_FROM = 12;
/** pod taśmą zawodnicy trzymają silnik na obrotach, choć gaz w symulacji jest jeszcze zerem */
const TAPE_RPM = 9000;

type Scale = typeof SPEED;

/** Kąt wskazówki w stopniach, 0 to pion; poza skalą staje na jej końcu. */
export function angle(scale: Scale, value: number): number {
  return scale.from + (Math.max(0, Math.min(scale.max, value)) / scale.max) * (scale.to - scale.from);
}

/** Obroty do pokazania: po upadku i wykluczeniu silnik milczy. */
export function shownRpm(b: Bike, phase: Phase): number {
  if (isOut(b)) return 0;
  return phase === 'ready' || phase === 'set' ? TAPE_RPM : engineRpm(b);
}

const at = (cx: number, cy: number, r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(cx + r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`;
};

const arc = (cx: number, cy: number, r: number, from: number, to: number) =>
  `M${at(cx, cy, r, from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${at(cx, cy, r, to)}`;

interface Dial {
  x: number;
  y: number;
  r: number;
  tick: number; // długość głównej kreski
}

/** Kreski co `step`, dłuższe i grubsze co `major`. */
function ticks(scale: Scale, { x, y, r, tick }: Dial, step: number, major: number) {
  let small = '';
  let big = '';
  for (let v = 0; v <= scale.max; v += step) {
    const deg = angle(scale, v);
    const main = v % major === 0;
    const line = `M${at(x, y, r, deg)}L${at(x, y, r - (main ? tick : tick * 0.6), deg)}`;
    if (main) big += line;
    else small += line;
  }
  return `<path class="small" d="${small}"/><path class="big" d="${big}"/>`;
}

function labels(scale: Scale, { x, y }: Dial, r: number, step: number) {
  let text = '';
  for (let v = 0; v <= scale.max; v += step) {
    const [lx, ly] = at(x, y, r, angle(scale, v)).split(' ');
    text += `<text x="${lx}" y="${ly}">${v}</text>`;
  }
  return `<g class="labels">${text}</g>`;
}

const KMH: Dial = { x: 100, y: 100, r: 88, tick: 12 };
const RPM: Dial = { x: 100, y: 158, r: 30, tick: 8 };
const red = arc(RPM.x, RPM.y, RPM.r - RPM.tick / 2, angle(REVS, RED_FROM), REVS.to);

// tarcza jest nieruchoma i leży na osobnej warstwie, więc co klatkę rysują się tylko wskazówki i liczba
const FACE = `<svg viewBox="0 0 200 200"><circle class="face" cx="100" cy="100" r="100"/>
<g class="kmh">${ticks(SPEED, KMH, 10, 20)}${labels(SPEED, KMH, 60, 20)}</g>
<g class="revs"><path class="red" d="${red}"/>${ticks(REVS, RPM, 2, 2)}</g></svg>`;

/** Wskazówka od promienia `from` do `to`; przy prędkości zaczyna się za liczbą, więc jej nie zasłania. */
const hand = (name: string, { x, y }: Dial, from: number, to: number, w: number) =>
  `<path class="hand ${name}" d="M${x - w} ${y - from}L${x - w * 0.3} ${y - to}H${x + w * 0.3}L${x + w} ${y - from}Z"/>`;

const HANDS = `<svg viewBox="0 0 200 200">${hand('rpm', RPM, 0, 25, 2)}<circle class="hub" cx="${RPM.x}" cy="${RPM.y}" r="4"/>${hand('kph', KMH, 40, 75, 3.5)}
<text class="now" x="100" y="97"></text><text class="unit" x="100" y="120">km/h</text></svg>`;

export function createDial(root: HTMLElement) {
  root.innerHTML = FACE + HANDS;
  const now = root.querySelector('.now')!;
  const kph = root.querySelector('.kph')!;
  const rpm = root.querySelector('.rpm')!;
  const turn = (el: Element, deg: number, { x, y }: Dial) => el.setAttribute('transform', `rotate(${deg.toFixed(1)} ${x} ${y})`);
  let shown = 0;
  let last = performance.now();

  return {
    update(b: Bike, phase: Phase) {
      const time = performance.now();
      // wskazówka obrotów ma bezwładność, inaczej skacze przy każdym puszczeniu gazu
      shown += (shownRpm(b, phase) - shown) * (1 - Math.exp(-(time - last) / 90));
      last = time;
      const speed = speedOf(b) * 3.6;
      now.textContent = speed.toFixed(0);
      turn(kph, angle(SPEED, speed), KMH);
      turn(rpm, angle(REVS, shown / 1000), RPM);
    },
  };
}
