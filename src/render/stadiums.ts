import * as THREE from 'three';
import type { Config } from '../sim/config';
import { innerRadius } from '../sim/track';
import type { Venue } from '../sim/tracks';
import { around, buildStands, type Tier } from './bowl';
import type { createCrowd } from './crowd';
import { box, mesh, pick } from './parts';
import { ribbon } from './ribbon';
import { brickTexture, concreteTexture } from './textures';

/*
 * Otwarte stadiony: Rybnik, Leszno i Wrocław, odtworzone na oko ze zdjęć.
 * s wzdłuż okrążenia: 0 to start, 0.25 pierwszy łuk, 0.5 przeciwległa prosta.
 */

type Crowd = ReturnType<typeof createCrowd>;

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
/** Mur z fakturą: cegła albo beton, pomalowany na `color`. */
function wall(color: number, texture: THREE.Texture, repeatY = 1) {
  texture.repeat.set(6, repeatY);
  return new THREE.MeshLambertMaterial({ map: texture, color, side: THREE.DoubleSide });
}
const at = (out: number, h: number) => ({ off: 'outer' as const, h, out });
const half = (cfg: Config) => cfg.track.straightLength / 2;
/** prosta startowa leży po stronie +z */
const home = (cfg: Config, z: number) => z > innerRadius(cfg);
/** odległość od środka stadionu do punktu `d` metrów za bandą: w bok i na szczycie łuku */
const side = (cfg: Config, d: number) => innerRadius(cfg) + cfg.track.straightWidth + d;
const end = (cfg: Config, d: number) => half(cfg) + innerRadius(cfg) + cfg.track.bendWidth + d;

/** Wał ziemny za ostatnim rzędem. */
function embankment(cfg: Config, group: THREE.Group, tier: Tier, from = 0, to = 1) {
  const last = tier.d + tier.rows * 1.5;
  const top = tier.h + (tier.rows - 1) * tier.rise;
  group.add(ribbon(cfg, at(last, top), at(last, top + 1), lambert(0x8b909a), from, to));
  group.add(ribbon(cfg, at(last, top), at(last + 10, 0), lambert(0x55793f), from, to));
}

/** Dach nad częścią okrążenia, na słupach z tyłu. */
function roof(cfg: Config, group: THREE.Group, from: number, to: number, o: { front: number; back: number; h: number; color: number; edge: number }) {
  group.add(ribbon(cfg, at(o.front, o.h), at(o.back, o.h + 1.2), new THREE.MeshBasicMaterial({ color: o.color, side: THREE.DoubleSide }), from, to));
  group.add(ribbon(cfg, at(o.front, o.h - 0.5), at(o.front, o.h + 0.2), lambert(o.edge), from, to));
  const posts = around(cfg, o.back, 1);
  const total = posts.length;
  for (let i = Math.round(from * total); i <= to * total; i += 8) {
    const p = posts[((i % total) + total) % total]!;
    box(group, 0xd9dbe0, [0.25, o.h + 1.2, 0.25], p.x, (o.h + 1.2) / 2, p.z);
    // zastrzał pod dachem
    const beam = box(group, 0xd9dbe0, [0.15, 0.15, o.back - o.front], p.x - p.out.x * ((o.back - o.front) / 2), o.h + 0.45, p.z - p.out.z * ((o.back - o.front) / 2));
    beam.rotation.y = p.turn;
  }
}

/** Cztery maszty w narożnikach: rura albo kratownica. */
function masts(cfg: Config, group: THREE.Group, height: number, lattice: boolean) {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const mast = new THREE.Group();
      mast.position.set(sx * (end(cfg, 16) - 10), 0, sz * (side(cfg, 26)));
      mast.rotation.y = Math.atan2(-mast.position.x, -mast.position.z); // lampy w stronę środka
      group.add(mast);
      if (lattice) {
        const lean = Math.atan(1.6 / height);
        for (const a of [-1, 1]) {
          for (const b of [-1, 1]) {
            const leg = box(mast, 0xc9ccd2, [0.22, height, 0.22], a * 1.4, height / 2, b * 1.4);
            leg.rotation.set(-b * lean, 0, a * lean);
          }
        }
        for (let y = 3; y < height; y += 3.5) {
          const w = 4.4 - (3.2 * y) / height;
          for (const b of [-1, 1]) {
            box(mast, 0xc9ccd2, [w, 0.14, 0.14], 0, y, (b * w) / 2);
            box(mast, 0xc9ccd2, [0.14, 0.14, w], (b * w) / 2, y, 0);
          }
        }
      } else mesh(mast, new THREE.CylinderGeometry(0.25, 0.55, height, 8), 0xd9dbe0, 0, height / 2, 0);
      box(mast, 0x3a4150, [4.6, 2.8, 0.4], 0, height + 0.6, 0);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 2; j++) box(mast, 0xfff6cf, [0.8, 0.9, 0.15], -1.5 + i, height + j * 1.3, 0.25);
      }
    }
  }
}

/** Rząd ciemnych okien na ścianie zwróconej w stronę -z (ku torowi). */
function windows(group: THREE.Group, x: number, y: number, z: number, width: number) {
  for (let dx = -width / 2 + 1.2; dx < width / 2 - 0.5; dx += 2.4) box(group, 0x1c2c3c, [1.9, 1.1, 0.15], x + dx, y, z);
}

/** Belka od punktu do punktu w płaszczyźnie przekroju trybuny (stałe x). */
function strut(group: THREE.Group, x: number, from: [y: number, z: number], to: [y: number, z: number], color = 0xd9dbe0) {
  const dy = to[0] - from[0];
  const dz = to[1] - from[1];
  const beam = box(group, color, [0.18, 0.18, Math.hypot(dy, dz)], x, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
  beam.rotation.x = -Math.atan2(dy, dz);
}

/** Trybuna główna w Rybniku: stalowy dach na tylnych słupach i żółty pawilon pod nim. */
function mainStand(cfg: Config, group: THREE.Group, width: number) {
  const back = side(cfg, 23);
  const front = side(cfg, 8);
  // kratownica: pas dolny wznosi się ku przodowi, górny jest prawie płaski
  for (let i = 0; i <= 6; i++) {
    const x = -width / 2 + (i * width) / 6;
    box(group, 0xd9dbe0, [0.3, 13.4, 0.3], x, 6.7, back);
    strut(group, x, [9.6, back], [12.7, front]);
    strut(group, x, [13.3, back], [13, front]);
    for (let k = 0; k < 6; k++) {
      const at0 = back + ((front - back) * k) / 6;
      const at1 = back + ((front - back) * (k + 1)) / 6;
      const low = 9.6 + (3.1 * k) / 6;
      strut(group, x, [low, at0], [13.3 - 0.05 * (k + 1), at1]);
    }
  }
  box(group, 0xdfe4e2, [width + 1, 0.15, back - front + 1], 0, 13.45, (back + front) / 2);
  box(group, 0x1f8a4c, [width + 1.4, 0.7, 0.35], 0, 13.2, front - 0.4);
  for (const x of [-width / 2 - 0.6, width / 2 + 0.6]) box(group, 0x1f8a4c, [0.3, 0.45, back - front + 1], x, 13.35, (back + front) / 2);
  for (let x = -width / 2 + 1.5; x < width / 2; x += 3) box(group, 0x2fae62, [0.9, 0.6, 0.6], x, 12.75, front - 0.2);

  // żółty pawilon: dwa piętra okien na stalowych nogach
  const z = side(cfg, 21);
  for (let x = -10; x <= 10; x += 4) box(group, 0xb9bcc2, [0.25, 6.6, 0.25], x, 3.3, z - 1.6);
  box(group, 0xe6b800, [22, 3.4, 3.6], 0, 8.3, z);
  box(group, 0xf4f4f4, [22.4, 0.25, 4], 0, 10.1, z);
  box(group, 0xf4f4f4, [22.4, 0.2, 4], 0, 6.6, z);
  windows(group, 0, 8.9, z - 1.85, 21);
  windows(group, 0, 7.4, z - 1.85, 21);
}

/** Zakręt przed metą: bez trybun, wieża sędziowska, telebim i niskie budynki. */
function lastBend(cfg: Config, group: THREE.Group) {
  const x = -end(cfg, 13);
  // twarzą do toru, czyli w +x
  const panes = (px: number, y: number, z: number, width: number) => {
    for (let dz = -width / 2 + 1.2; dz < width / 2 - 0.5; dz += 2.4) box(group, 0x1c2c3c, [0.15, 1.1, 1.9], px, y, z + dz);
  };
  // długi piętrowy budynek w poprzek łuku i niższe skrzydło
  for (const [z, length, height] of [
    [14, 30, 6.4],
    [-26, 18, 4.2],
  ] as const) {
    box(group, 0xeceae2, [7, height, length], x - 4, height / 2, z);
    box(group, 0x6d7076, [7.6, 0.35, length + 0.6], x - 4, height + 0.15, z);
    for (let y = 1.8; y < height - 0.6; y += 2.6) panes(x - 0.45, y, z, length);
  }
  // wieża z przeszkloną kabiną
  box(group, 0xd5d6d2, [5, 15, 5], x - 3, 7.5, -6);
  for (let y = 3; y < 12; y += 3) panes(x - 0.45, y, -6, 5);
  box(group, 0x1c2c3c, [5.8, 2.2, 5.8], x - 3, 16, -6);
  box(group, 0xeceae2, [6.4, 0.4, 6.4], x - 3, 17.3, -6);
  // telebim obok wieży
  box(group, 0x101216, [0.5, 5, 8], x, 10.5, -14);
  box(group, 0x2fae62, [0.1, 3.8, 6.8], x + 0.32, 10.5, -14);
  for (const dz of [-17, -11]) box(group, 0x8b909a, [0.3, 8, 0.3], x, 4, dz);
  // siatka odgradzająca park maszyn
  group.add(ribbon(cfg, at(5, 0), at(5, 2), new THREE.MeshLambertMaterial({ color: 0x9aa0a8, side: THREE.DoubleSide, transparent: true, opacity: 0.45 }), 0.6, 0.9));
}

function rybnik(cfg: Config, group: THREE.Group, crowd: Crowd) {
  const tier = { d: 6, h: 1, rows: 9, rise: 0.6 };
  const width = 40;
  const main = (x: number, z: number) => home(cfg, z) && Math.abs(x) < width / 2;
  // trybuny: prosta startowa, pierwszy łuk i przeciwległa prosta
  const L = cfg.track.straightLength;
  const share = L / 2 / (2 * L + 2 * Math.PI * cfg.track.radius);
  const span: [number, number] = [-share, 0.5 + share];
  buildStands(cfg, group, crowd, {
    tiers: [tier],
    span,
    skip: ({ x }) => x < -half(cfg),
    color: ({ x, z }) => (main(x, z) ? 0x3aa55c : 0xded5d3),
    full: 0.25,
  });
  embankment(cfg, group, tier, ...span);
  group.add(ribbon(cfg, at(4.8, 0), at(4.8, 1.3), wall(0x9a4440, concreteTexture(), 0.5), ...span));
  // czerwone barierki w połowie trybun
  group.add(ribbon(cfg, at(12, 4.3), at(12, 4.42), lambert(0xa8242c), ...span));
  for (const p of around(cfg, 12, 2.5)) {
    if (p.x < -half(cfg) || main(p.x, p.z)) continue;
    box(group, 0xa8242c, [0.1, 1, 0.1], p.x, 3.9, p.z);
  }
  // jasny mur na koronie wału, a za nim las
  const top = tier.h + (tier.rows - 1) * tier.rise;
  group.add(ribbon(cfg, at(24, 0), at(24, top + 3.4), wall(0xe4e0c8, concreteTexture(), 2), ...span));
  mainStand(cfg, group, width);
  for (let i = 0; i < 260; i++) {
    const x = (Math.random() - 0.5) * (L + 90);
    const z = side(cfg, 29 + Math.random() * 22);
    const size = 0.8 + Math.random() * 0.7;
    const crown = mesh(group, new THREE.SphereGeometry(3.2, 6, 4), pick([0x2f5c2c, 0x3f7034, 0x24482a]), x, 7 * size, z);
    crown.scale.set(size, size * 1.5, size);
  }
  lastBend(cfg, group);
  masts(cfg, group, 34, false);
}

function leszno(cfg: Config, group: THREE.Group, crowd: Crowd) {
  const tier = { d: 7, h: 1.2, rows: 10, rise: 0.6 };
  buildStands(cfg, group, crowd, {
    tiers: [tier],
    color: ({ x }) => (Math.floor((x + 200) / 11) % 4 ? 0x1f5fc0 : 0x2a78d8),
    full: 0.32,
  });
  embankment(cfg, group, tier);
  group.add(ribbon(cfg, at(5.5, 0), at(5.5, 1.2), wall(0xd8d3c6, concreteTexture(), 0.5)));
  group.add(ribbon(cfg, at(5.4, 1.2), at(5.4, 2), lambert(0x1f5fc0)));
  // niebieski budynek z wieżą sędziowską przy prostej startowej
  const z = side(cfg, 26);
  box(group, 0x3b7dc4, [34, 12, 7], 0, 6, z);
  box(group, 0x2f6aa8, [36, 0.5, 9], 0, 12.3, z - 0.8);
  windows(group, 0, 10.2, z - 3.55, 34);
  box(group, 0x3b7dc4, [10, 4, 6], 0, 14.4, z);
  windows(group, 0, 14.8, z - 3.05, 10);
  box(group, 0xf4f4f4, [11, 0.4, 7], 0, 16.6, z);
  // telebim nad pierwszym łukiem
  const x = end(cfg, 24);
  box(group, 0x101216, [0.4, 4, 8], x, 12, 8);
  for (const dz of [5, 11]) box(group, 0x8b909a, [0.3, 10, 0.3], x + 0.2, 5, dz);
  masts(cfg, group, 36, false);
}

function wroclaw(cfg: Config, group: THREE.Group, crowd: Crowd) {
  const tier = { d: 6, h: 1.4, rows: 9, rise: 0.65 };
  const covered = (x: number, z: number) => z > innerRadius(cfg) * 0.3 && Math.abs(x) < half(cfg) + 30;
  const blocks = [0xc9322b, 0xf2c200, 0x1f56b5];
  buildStands(cfg, group, crowd, {
    tiers: [tier],
    color: ({ x, z }) => (covered(x, z) ? 0x9aa0a8 : blocks[Math.floor((x + 200) / 9) % 3]!),
    full: 0.3,
  });
  group.add(ribbon(cfg, at(4.8, 0), at(4.8, 1.5), wall(0xe0dbd0, concreteTexture(), 0.5)));
  // ceglany mur zewnętrzny z jasnym gzymsem
  const top = tier.h + (tier.rows - 1) * tier.rise;
  const last = tier.d + tier.rows * 1.5;
  group.add(ribbon(cfg, at(last, 0), at(last, top + 0.6), wall(0xd9a08c, brickTexture(), 3)));
  group.add(ribbon(cfg, at(last - 0.1, top + 0.6), at(last - 0.1, top + 1.1), lambert(0xe6e0d2)));
  // biały dach od strony startu, zachodzący na oba łuki
  roof(cfg, group, -0.22, 0.22, { front: 6, back: 21, h: 11, color: 0xeef0f2, edge: 0xc9ccd2 });
  // ceglana wieża za przeciwległą prostą
  const z = -side(cfg, 34);
  box(group, 0xa4503a, [5, 28, 5], -8, 14, z);
  box(group, 0xe6e0d2, [5.8, 1, 5.8], -8, 28.5, z);
  box(group, 0xa4503a, [4, 3, 4], -8, 30.5, z);
  masts(cfg, group, 38, true);
}

export const STADIUMS: Partial<Record<Venue, (cfg: Config, group: THREE.Group, crowd: Crowd) => void>> = {
  rybnik,
  leszno,
  wroclaw,
};

/** Widok „z trybuny”: z górnych rzędów przy prostej startowej, pod dachem. */
export function standCamera(cfg: Config) {
  const { venue, radius, straightWidth } = cfg.track;
  if (venue === 'classic') return { y: 16, z: radius + straightWidth + 26 };
  return { y: venue === 'torun' ? 13 : 9.5, z: innerRadius(cfg) + straightWidth + 16 };
}
