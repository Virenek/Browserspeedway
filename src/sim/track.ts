import { atan2, cos, hypot, sin } from './dmath';
import type { Config } from './config';
import { clamp } from './math';

/*
 * Tor to „stadion”: odcinek od (-L/2, 0) do (L/2, 0) odsunięty o promień.
 * Jazda przeciwnie do ruchu wskazówek zegara, dolna prosta w stronę +x.
 */

export interface TrackPoint {
  /** odległość od krawężnika w stronę bandy (ujemna = za krawężnikiem) */
  offset: number;
  width: number;
  /** jednostkowa normalna skierowana na zewnątrz toru */
  nx: number;
  ny: number;
}

export const innerRadius = (cfg: Config) => cfg.track.radius - 1;

export function widthAt(cfg: Config, x: number, nx: number): number {
  const { straightWidth, bendWidth, straightLength } = cfg.track;
  // na łuku |nx| rośnie od 0 (wejście) do 1 (wierzchołek)
  const inBend = Math.abs(x) > straightLength / 2;
  return straightWidth + (inBend ? (bendWidth - straightWidth) * Math.abs(nx) : 0);
}

export function locate(cfg: Config, x: number, y: number): TrackPoint {
  const half = cfg.track.straightLength / 2;
  const dx = x - clamp(x, -half, half);
  const d = hypot(dx, y);
  const nx = d > 1e-9 ? dx / d : 0;
  const ny = d > 1e-9 ? y / d : -1;
  return { offset: d - innerRadius(cfg), width: widthAt(cfg, x, nx), nx, ny };
}

/** Punkt w odległości `offset` od krawężnika dla parametru s ∈ [0, 1) wzdłuż okrążenia. */
export function pointOnTrack(cfg: Config, s: number, offset: number | 'outer') {
  const L = cfg.track.straightLength;
  const R = cfg.track.radius;
  const total = 2 * L + 2 * Math.PI * R;
  let m = (((s % 1) + 1) % 1) * total;
  let cx: number;
  let nx: number;
  let ny: number;
  // start w środku dolnej prostej
  m = (m + L / 2) % total;
  if (m < L) {
    cx = -L / 2 + m;
    nx = 0;
    ny = -1;
  } else if (m < L + Math.PI * R) {
    const a = -Math.PI / 2 + (m - L) / R;
    cx = L / 2;
    nx = cos(a);
    ny = sin(a);
  } else if (m < 2 * L + Math.PI * R) {
    cx = L / 2 - (m - L - Math.PI * R);
    nx = 0;
    ny = 1;
  } else {
    const a = Math.PI / 2 + (m - 2 * L - Math.PI * R) / R;
    cx = -L / 2;
    nx = cos(a);
    ny = sin(a);
  }
  const off = offset === 'outer' ? widthAt(cfg, cx + nx * R, nx) : offset;
  const r = innerRadius(cfg) + off;
  return { x: cx + nx * r, y: ny * r, heading: atan2(nx, -ny) };
}

export const GATES = 4;

/** Czy odcinek ruchu przeciął punkt kontrolny na torze (nie przez murawę ani za bandą). */
export function crossedGate(
  cfg: Config,
  gate: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
): boolean {
  const half = cfg.track.straightLength / 2;
  const crossed = [
    from.x < 0 && to.x >= 0 && to.y < 0, // meta na dolnej prostej
    from.y < 0 && to.y >= 0 && to.x > half, // prawy łuk
    from.x > 0 && to.x <= 0 && to.y > 0, // przeciwległa prosta
    from.y > 0 && to.y <= 0 && to.x < -half, // lewy łuk
  ][gate];
  if (!crossed) return false;
  const loc = locate(cfg, to.x, to.y);
  return loc.offset >= -cfg.fall.grassDepth && loc.offset <= loc.width;
}

export const trackLength = (cfg: Config) =>
  2 * cfg.track.straightLength + 2 * Math.PI * cfg.track.radius;

/** Odległość wzdłuż linii pomiarowej od startu, w [0, długość toru). */
export function trackProgress(cfg: Config, x: number, y: number): number {
  const L = cfg.track.straightLength;
  const R = cfg.track.radius;
  const half = L / 2;
  const bend = Math.PI * R;
  if (x > half) return half + (atan2(y, x - half) + Math.PI / 2) * R;
  if (x < -half) {
    const a = atan2(y, x + half) - Math.PI / 2;
    return half + bend + L + (a < 0 ? a + 2 * Math.PI : a) * R;
  }
  if (y > 0) return half + bend + (half - x);
  return x >= 0 ? x : trackLength(cfg) + x;
}

/** Kierunek toru (rad) w danym miejscu. */
export function trackHeading(cfg: Config, x: number, y: number): number {
  const { nx, ny } = locate(cfg, x, y);
  return atan2(nx, -ny);
}

/** Miejsce na przyszłą mapę nawierzchni. */
export function getGrip(_x: number, _y: number): number {
  return 1;
}
