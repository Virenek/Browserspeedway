import * as THREE from 'three';
import type { Config } from '../sim/config';
import { pointOnTrack, trackLength } from '../sim/track';
import type { createCrowd, Place } from './crowd';
import { box, lambert } from './parts';
import { ribbon } from './ribbon';
import { concreteTexture } from './textures';

/*
 * Trybuny opasujące tor, równolegle do bandy. Odległości `d` to metry za bandą.
 */

const ROW = 1.5; // głębokość rzędu
const CHAIRS = 0.8; // krzesełka od krawędzi rzędu
const SPACING = 0.6; // odstęp krzesełek
const SECTOR = 13; // m między schodami
const STAIRS = 1.3; // szerokość schodów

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

/** Punkty co `step` metrów po linii `d` metrów za bandą; `turn` patrzy na tor, `s` to część okrążenia. */
export function around(cfg: Config, d: number, step: number) {
  const fine = Math.ceil(trackLength(cfg) * 8);
  const found: { x: number; z: number; out: { x: number; z: number }; turn: number; s: number }[] = [];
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
    found.push({ x, z, out, turn: Math.atan2(-out.x, -out.z), s: i / fine });
  }
  return found;
}

type Aisle = ReturnType<typeof around>[number];

/** Plastikowe krzesełko: wygięte oparcie i siedzisko. Miednica kibica w (0, 0, 0), przód w +z. */
function chairGeometry() {
  const side = new THREE.Shape([[0.24, -0.1], [-0.1, -0.13], [-0.19, 0.1], [-0.21, 0.3], [-0.17, 0.3], [-0.14, 0.1], [-0.07, -0.08], [0.24, -0.05]].map(([z, y]) => new THREE.Vector2(z!, y!)));
  const g = new THREE.ExtrudeGeometry(side, { depth: 0.46, bevelEnabled: false });
  g.translate(0, 0, -0.23);
  g.rotateY(-Math.PI / 2); // x przekroju staje się przodem
  return g;
}

export function buildStands(cfg: Config, group: THREE.Group, crowd: ReturnType<typeof createCrowd>, bowl: Bowl) {
  const slabs = concreteTexture();
  slabs.repeat.set(4, 0.5);
  const concrete = new THREE.MeshLambertMaterial({ map: slabs, color: 0xb9bcc0, side: THREE.DoubleSide });
  const riser = new THREE.MeshLambertMaterial({ map: slabs, color: 0x8b8e94, side: THREE.DoubleSide });
  const seats: { x: number; y: number; z: number; turn: number; color: number }[] = [];
  const places: Place[] = [];

  const [from, to] = bowl.span ?? [0, 1];
  /** Stopień w pół wysokości rzędu z żółtą krawędzią i słupek poręczy; `deep` metrów za przejściem z pierwszego rzędu. */
  function stairs(aisles: Aisle[], tier: number, row: number, deep: number, top: number, rise: number) {
    for (const a of aisles) {
      const x = a.x + a.out.x * deep;
      const z = a.z + a.out.z * deep;
      const seat = { x, z, tier, row };
      if (bowl.skip?.(seat) || bowl.clear?.(seat)) continue;
      if (row) box(group, 0xaeada7, [STAIRS, rise / 2, 0.7], x, top - rise * 0.75, z).rotation.y = a.turn;
      box(group, 0xc2a43c, [STAIRS, 0.03, 0.09], x + a.out.x * 0.4, top + 0.015, z + a.out.z * 0.4).rotation.y = a.turn;
      if (row % 2 === 0) box(group, 0xc7c9cb, [0.05, 1, 0.05], x + a.out.x * 0.5, top + 0.5, z + a.out.z * 0.5);
    }
  }
  /** Barierka przed pierwszym rzędem. */
  function railing(out: number, h: number) {
    const tube = new THREE.MeshLambertMaterial({ color: 0xc7c9cb, side: THREE.DoubleSide });
    for (const y of [0.55, 1.02]) group.add(ribbon(cfg, { off: 'outer', h: h + y - 0.03, out }, { off: 'outer', h: h + y + 0.03, out }, tube, from, to));
    for (const p of around(cfg, out, 2.2)) {
      if (!bowl.skip?.({ x: p.x, z: p.z, tier: 0, row: 0 })) box(group, 0xc7c9cb, [0.05, 1.04, 0.05], p.x, h + 0.5, p.z);
    }
  }
  bowl.tiers.forEach(({ d, h, rows, rise }, tier) => {
    // przejścia wyznacza pierwszy rząd i biegną prosto w górę; dalsze rzędy są na łuku dłuższe
    const aisles = around(cfg, d + CHAIRS, SECTOR);
    for (let row = 0; row < rows; row++) {
      const near = d + row * ROW;
      const top = h + row * rise;
      group.add(ribbon(cfg, { off: 'outer', h: row ? top - rise : top - 1, out: near }, { off: 'outer', h: top, out: near }, riser, from, to));
      group.add(ribbon(cfg, { off: 'outer', h: top, out: near }, { off: 'outer', h: top, out: near + ROW }, concrete, from, to));
      let sector = 0;
      for (const p of around(cfg, near + CHAIRS, SPACING)) {
        const seat = { x: p.x, z: p.z, tier, row };
        if (bowl.skip?.(seat)) continue;
        const clear = bowl.clear?.(seat) ?? false;
        while (sector + 1 < aisles.length && aisles[sector + 1]!.s <= p.s) sector++;
        const aside = (a: Aisle) => Math.hypot(p.x - a.x, p.z - a.z) < rows * ROW + 1 && Math.abs((p.x - a.x) * a.out.z - (p.z - a.z) * a.out.x) < STAIRS / 2 + 0.25;
        if (!clear && (aside(aisles[sector]!) || aside(aisles[(sector + 1) % aisles.length]!))) continue; // schody między sektorami
        seats.push({ x: p.x, y: top + 0.47, z: p.z, turn: p.turn, color: bowl.color(seat) });
        // jedne sektory są pełne, inne luźniejsze, a najwyżej zawsze zostaje trochę miejsca
        const luck = Math.sin(sector * 12.9898 + tier * 4.1) * 43758.5453;
        const full = bowl.full * (0.72 + 0.36 * (luck - Math.floor(luck))) - (row / rows) * 0.12;
        if (clear || Math.random() > full) continue;
        // górne piętro jest daleko od toru, więc wszyscy kibice są tam obrazkami
        places.push({ at: new THREE.Vector3(p.x, top + 0.47, p.z), turn: p.turn, row: tier ? rows : row });
      }
      stairs(aisles, tier, row, near - d - CHAIRS - 0.35, top, row ? rise : 1);
    }
    railing(d + 0.08, h);
  });

  const chairs = new THREE.InstancedMesh(chairGeometry(), lambert(0xffffff), seats.length);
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
  crowd.seat(places);
}
