import * as THREE from 'three';
import type { Config } from '../sim/config';
import { pointOnTrack, trackLength } from '../sim/track';
import type { createCrowd, Place } from './crowd';
import { lambert } from './parts';
import { ribbon } from './ribbon';
import { concreteTexture } from './textures';

/*
 * Trybuny opasujące tor, równolegle do bandy. Odległości `d` to metry za bandą.
 */

const ROW = 1.5; // głębokość rzędu
const SPACING = 0.7; // odstęp krzesełek

export interface Tier {
  d: number;
  h: number;
  rows: number;
  /** o ile wyżej stoi następny rząd */
  rise: number;
}

export interface Seat {
  x: number;
  z: number;
  tier: number;
  row: number;
}

export interface Bowl {
  tiers: Tier[];
  color(seat: Seat): number;
  /** sektor z napisem: bez schodów i kibiców, żeby litery było widać */
  clear?(seat: Seat): boolean;
  /** jaka część miejsc jest zajęta */
  full: number;
  /** fragment okrążenia z trybunami (domyślnie całe) */
  span?: [from: number, to: number];
  /** gdzie nie stawiać krzesełek */
  skip?(seat: Seat): boolean;
}

/** Punkty co `step` metrów po linii `d` metrów za bandą; `turn` patrzy na tor. */
export function around(cfg: Config, d: number, step: number) {
  const fine = Math.ceil(trackLength(cfg) * 8);
  const found: { x: number; z: number; out: { x: number; z: number }; turn: number; along: number }[] = [];
  let px = 0;
  let pz = 0;
  let along = 0;
  let next = 0;
  for (let i = 0; i <= fine; i++) {
    const p = pointOnTrack(cfg, i / fine, 'outer');
    const out = { x: Math.sin(p.heading), z: Math.cos(p.heading) };
    const x = p.x + out.x * d;
    const z = -p.y + out.z * d;
    if (i > 0) along += Math.hypot(x - px, z - pz);
    px = x;
    pz = z;
    if (along < next || i === fine) continue;
    next += step;
    found.push({ x, z, out, turn: Math.atan2(-out.x, -out.z), along });
  }
  return found;
}

export function buildStands(cfg: Config, group: THREE.Group, crowd: ReturnType<typeof createCrowd>, bowl: Bowl) {
  const slabs = concreteTexture();
  slabs.repeat.set(4, 0.5);
  const concrete = new THREE.MeshLambertMaterial({ map: slabs, color: 0xb9bcc0, side: THREE.DoubleSide });
  const riser = new THREE.MeshLambertMaterial({ map: slabs, color: 0x8b8e94, side: THREE.DoubleSide });
  const seats: { x: number; y: number; z: number; turn: number; color: number }[] = [];
  const places: Place[] = [];

  const [from, to] = bowl.span ?? [0, 1];
  bowl.tiers.forEach(({ d, h, rows, rise }, tier) => {
    for (let row = 0; row < rows; row++) {
      const near = d + row * ROW;
      const top = h + row * rise;
      group.add(ribbon(cfg, { off: 'outer', h: row ? top - rise : top - 1, out: near }, { off: 'outer', h: top, out: near }, riser, from, to));
      group.add(ribbon(cfg, { off: 'outer', h: top, out: near }, { off: 'outer', h: top, out: near + ROW }, concrete, from, to));
      for (const p of around(cfg, near + 0.8, SPACING)) {
        const seat = { x: p.x, z: p.z, tier, row };
        if (bowl.skip?.(seat)) continue;
        const clear = bowl.clear?.(seat) ?? false;
        if (!clear && p.along % 13 < 1.2) continue; // schody między sektorami
        seats.push({ x: p.x, y: top + 0.55, z: p.z, turn: p.turn, color: bowl.color(seat) });
        if (clear || Math.random() > bowl.full) continue;
        places.push({ at: new THREE.Vector3(p.x - p.out.x * 0.2, top + 0.5, p.z - p.out.z * 0.2), turn: p.turn });
      }
    }
  });

  const chairs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.68, 0.72, 0.12), lambert(0xffffff), seats.length);
  const matrix = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();
  seats.forEach((s, i) => {
    chairs.setMatrixAt(i, matrix.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, s.turn), one));
    chairs.setColorAt(i, color.set(s.color));
  });
  group.add(chairs);
  crowd.seat(group, places);
}
