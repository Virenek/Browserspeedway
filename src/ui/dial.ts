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

interface Band {
  x: number;
  y: number;
  r: number; // zewnętrzna szyna
  width: number;
  label: number; // promień cyfr
}

/** Podziałka jak na starych zegarach: dwie szyny, między nimi kreski, grubsze co `major`, cyfry co `text`. */
function band(scale: Scale, { x, y, r, width, label }: Band, step: number, major: number, text: number) {
  let small = '';
  let big = '';
  let labels = '';
  for (let i = 0; i * step <= scale.max; i++) {
    const v = i * step;
    const deg = angle(scale, v);
    const line = `M${at(x, y, r, deg)}L${at(x, y, r - width, deg)}`;
    if (v % major === 0) big += line;
    else small += line;
    if (v % text === 0) {
      const [lx, ly] = at(x, y, label, deg).split(' ');
      labels += `<text x="${lx}" y="${ly}">${v}</text>`;
    }
  }
  const rails = arc(x, y, r, scale.from, scale.to) + arc(x, y, r - width, scale.from, scale.to);
  return `<path class="small" d="${small}"/><path class="big" d="${big}"/><path class="rail" d="${rails}"/><g class="labels">${labels}</g>`;
}

const KMH: Band = { x: 100, y: 100, r: 80, width: 10, label: 57 };
const RPM: Band = { x: 100, y: 156, r: 34, width: 6, label: 21 };
const red = arc(RPM.x, RPM.y, RPM.r - RPM.width / 2, angle(REVS, RED_FROM), REVS.to);

// tarcza jest nieruchoma i leży na osobnej warstwie, więc co klatkę rysują się tylko wskazówki
const FACE = `<svg class="face" viewBox="0 0 200 200">
<defs>
<radialGradient id="dial-face" cx="0.42" cy="0.32" r="0.75"><stop offset="0" stop-color="#34363a"/><stop offset="0.55" stop-color="#1b1c1f"/><stop offset="1" stop-color="#0a0a0c"/></radialGradient>
<radialGradient id="dial-edge"><stop offset="0.86" stop-opacity="0"/><stop offset="1" stop-opacity="0.85"/></radialGradient>
<linearGradient id="dial-lcd" x2="0" y2="1"><stop offset="0" stop-color="#6d7358"/><stop offset="0.25" stop-color="#98a07c"/><stop offset="1" stop-color="#a9b08b"/></linearGradient>
</defs>
<circle cx="100" cy="100" r="86" fill="url(#dial-face)"/>
<g class="kmh">${band(SPEED, KMH, 2, 10, 20)}</g>
<g class="revs"><path class="red" d="${red}"/>${band(REVS, RPM, 0.5, 2, 2)}</g>
<text class="unit" x="100" y="173">OBR/MIN x 1000</text>
<rect class="frame" x="69" y="59.5" width="62" height="23" rx="2.5"/><rect x="71" y="61.5" width="58" height="19" rx="1" fill="url(#dial-lcd)"/>
<text class="lcd ghost" x="105" y="71.5">888</text><text class="lcd now" x="105" y="71.5"></text><text class="lcd kmh-unit" x="107.5" y="74.5">km/h</text>
<circle cx="100" cy="100" r="86" fill="url(#dial-edge)"/>
</svg>`;

/** Wskazówka z cieniem na tarczy, jaśniejszą krawędzią i kołpakiem na osi. */
const hand = (name: string, { x, y }: Band, length: number, w: number, hub: number) => {
  const tip = y - length;
  const blade = `M${x - w} ${y}L${x - w * 0.35} ${tip}H${x + w * 0.35}L${x + w} ${y}Z`;
  return `<g transform="translate(1.6 2.4)"><path class="${name} shade" d="${blade}"/></g>
<g class="${name}"><path class="blade" d="${blade}"/><path class="shine" d="M${x - w} ${y}L${x - w * 0.35} ${tip}H${x}V${y}Z"/></g>
<circle class="shade" cx="${x + 1.2}" cy="${y + 2}" r="${hub + 0.6}"/><circle cx="${x}" cy="${y}" r="${hub}" fill="url(#dial-hub)"/>`;
};

const HANDS = `<svg class="hands" viewBox="0 0 200 200">
<defs><radialGradient id="dial-hub" cx="0.35" cy="0.28" r="0.8"><stop offset="0" stop-color="#5a5c61"/><stop offset="0.45" stop-color="#232427"/><stop offset="1" stop-color="#08080a"/></radialGradient></defs>
${hand('rpm', RPM, 30, 1.7, 6.5)}${hand('kph', KMH, 73, 2.6, 10.5)}
</svg>`;

export function createDial(root: HTMLElement) {
  root.innerHTML = `<div class="chrome"></div>${FACE}${HANDS}<div class="glass"></div>`;
  const now = root.querySelector('.now')!;
  // każda wskazówka to ostrze i jego cień
  const kph = root.querySelectorAll('.kph');
  const rpm = root.querySelectorAll('.rpm');
  const turn = (hands: NodeListOf<Element>, deg: number, { x, y }: Band) => {
    for (const el of hands) el.setAttribute('transform', `rotate(${deg.toFixed(1)} ${x} ${y})`);
  };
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
