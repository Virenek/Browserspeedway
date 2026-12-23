import * as THREE from 'three';
import type { Config } from '../sim/config';
import { around, buildStands, type Seat } from './bowl';
import type { createCrowd } from './crowd';
import { box } from './parts';
import { ribbon } from './ribbon';
import { concreteTexture } from './textures';

/*
 * Stadion w Toruniu ze zdjęć: zamknięty pierścień dwóch pięter krzesełek, żółtych
 * i niebieskich, jasny dach nad trybunami i częścią toru, otwarty środek.
 * Odległości `d` liczone są w metrach za bandą.
 */

const YELLOW = 0xf2c200;
const BLUE = 0x1f56b5;
const TIERS = [
  { d: 4.8, h: 1, rows: 6, rise: 0.7 },
  { d: 15, h: 7.2, rows: 6, rise: 0.85 },
];
const BACK = 25; // tylna ściana
const ROOF = { inner: -4, innerH: 17, outer: 29, outerH: 14.5 };

/** Litery 5×5 do napisu z krzesełek; szósty, górny rząd to kreska nad Ń. */
const LETTERS = [
  ['.....', '#####', '..#..', '..#..', '..#..', '..#..'],
  ['.....', '.###.', '#...#', '#...#', '#...#', '.###.'],
  ['.....', '####.', '#...#', '####.', '#..#.', '#...#'],
  ['.....', '#...#', '#...#', '#...#', '#...#', '.###.'],
  ['...#.', '#...#', '##..#', '#.#.#', '#..##', '#...#'],
];
const CELL = 1.75; // m na kratkę litery
const WORD = (LETTERS.length * 6 - 1) * CELL;

/** Na przeciwległej prostej żółte z niebieskim napisem, na łukach niebieskie, od startu mieszane. */
function seatColor(cfg: Config, x: number, z: number, upper: boolean, row: number) {
  const half = cfg.track.straightLength / 2;
  if (Math.abs(x) > half + 4) return BLUE;
  if (z > 0) return Math.floor((x + half) / 9) % 2 ? BLUE : YELLOW;
  if (!upper) return YELLOW;
  const column = Math.floor((x + WORD / 2) / CELL);
  const letter = LETTERS[Math.floor(column / 6)];
  return letter?.[5 - row]![column % 6] === '#' ? BLUE : YELLOW;
}

/** Napis na przezroczystym albo kolorowym pasie, powtarzany wokół stadionu. */
function band(text: string, background: string, ink: string, repeat: number) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1024, 64);
  ctx.fillStyle = ink;
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 34);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  // wstęga ma u = 0..60 na okrążenie i v = 0..2 w poprzek
  t.repeat.set(-repeat / 60, 0.5); // ujemne: od środka stadionu napis czyta się w prawo
  return new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide });
}

/** Spód dachu: jasne płyty i ciemne kratownice. */
function roofTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d9dee3';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#6f767f';
  ctx.lineWidth = 7;
  ctx.strokeRect(0, 0, 128, 128);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(128, 128);
  for (const y of [32, 64, 96]) {
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
  }
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(1.5, 2.5);
  return t;
}

export function buildTorun(cfg: Config, group: THREE.Group, crowd: ReturnType<typeof createCrowd>) {
  const lettered = ({ x, z, tier }: Seat) => tier === 1 && z < 0 && Math.abs(x) < WORD / 2 + 2;
  buildStands(cfg, group, crowd, {
    tiers: TIERS,
    color: ({ x, z, tier, row }) => seatColor(cfg, x, z, tier === 1, row),
    clear: lettered,
    full: 0.88,
  });

  const side = THREE.DoubleSide;
  const at = (out: number, h: number) => ({ off: 'outer' as const, h, out });

  const slabs = concreteTexture();
  slabs.repeat.set(6, 2);

  // balkon między piętrami z napisem i ściana pod pierwszym rzędem
  group.add(ribbon(cfg, at(14.3, 5.6), at(14.3, 6.7), band('TORUŃ', '#1f56b5', '#ffffff', 20)));
  group.add(ribbon(cfg, at(4.6, 0), at(4.6, 1.1), new THREE.MeshLambertMaterial({ map: slabs, color: 0x6d7178, side })));
  // za ostatnim rzędem ściana, a nad nią prześwit pod dachem
  group.add(ribbon(cfg, at(BACK, 0), at(BACK, 11.6), new THREE.MeshLambertMaterial({ map: slabs, color: 0x4c525b, side })));
  group.add(ribbon(cfg, at(BACK + 0.2, 8), at(BACK + 0.2, 10), band('TORUŃ', '#f2c200', '#1f56b5', 6)));

  // dach: bez oświetlenia, bo od spodu byłby czarny
  const roof = new THREE.MeshBasicMaterial({ map: roofTexture(), side, fog: false });
  group.add(ribbon(cfg, at(ROOF.inner, ROOF.innerH), at(ROOF.outer, ROOF.outerH), roof));
  group.add(ribbon(cfg, at(ROOF.inner, ROOF.innerH - 0.5), at(ROOF.inner, ROOF.innerH + 0.3), new THREE.MeshLambertMaterial({ color: 0x4a5058, side })));

  // lampy pod wewnętrzną krawędzią
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff6cf });
  for (const p of around(cfg, ROOF.inner + 0.6, 9)) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(1, 0.35, 0.35), lamp);
    light.position.set(p.x, ROOF.innerH - 0.7, p.z);
    light.rotation.y = p.turn;
    group.add(light);
  }

  // białe słupy nośne i maszty kratownicy nad dachem
  for (const p of around(cfg, BACK + 3, 8)) {
    box(group, 0xe8eaee, [0.25, ROOF.outerH, 0.25], p.x, ROOF.outerH / 2, p.z);
    box(group, 0xe8eaee, [0.2, 3, 0.2], p.x, ROOF.outerH + 1.5, p.z);
  }

  // telebim pod dachem na pierwszym łuku
  const x = cfg.track.straightLength / 2 + cfg.track.radius - 1 + cfg.track.bendWidth + 13;
  box(group, 0x101216, [0.4, 3.2, 7], x, 12.8, 0);
}
