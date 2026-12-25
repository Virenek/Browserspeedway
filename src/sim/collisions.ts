import { atan2, cos, hypot, sin } from './dmath';
import { isOut, shake } from './bike';
import type { Config } from './config';
import { clamp, wrapAngle } from './math';
import { noteContact } from './referee';
import type { Bike } from './types';

/** Najbliższe sobie punkty na osiach dwóch motocykli: wektor od a do b. */
function gapBetween(a: Bike, b: Bike, half: number) {
  const axis = (k: Bike) => ({ x: cos(k.heading), y: sin(k.heading) });
  const u = axis(a);
  const v = axis(b);
  const onAxis = (k: Bike, dir: { x: number; y: number }, px: number, py: number) =>
    clamp((px - k.x) * dir.x + (py - k.y) * dir.y, -half, half);
  // kilka naprzemiennych rzutów wystarcza dla dwóch krótkich odcinków
  let s = 0;
  let t = 0;
  for (let n = 0; n < 4; n++) {
    t = onAxis(b, v, a.x + u.x * s, a.y + u.y * s);
    s = onAxis(a, u, b.x + v.x * t, b.y + v.y * t);
  }
  return { x: b.x + v.x * t - (a.x + u.x * s), y: b.y + v.y * t - (a.y + u.y * s) };
}

/**
 * Kontakt ma trzy stopnie: otarcie, zachwianie (motocykl zarzuca i traci prędkość,
 * w głębokim uślizgu może się przez to przewrócić) i upadek.
 * Leżący i ci po mecie nie biorą udziału.
 */
export function collide(bikes: Bike[], cfg: Config) {
  const k = cfg.collision;
  for (let i = 0; i < bikes.length; i++) {
    for (let j = i + 1; j < bikes.length; j++) {
      const a = bikes[i]!;
      const b = bikes[j]!;
      if (isOut(a) || isOut(b) || a.finishTime !== null || b.finishTime !== null) continue;
      const gap = gapBetween(a, b, k.halfLength);
      const d = hypot(gap.x, gap.y);
      if (d >= 2 * k.radius || d < 1e-6) continue;
      const nx = gap.x / d;
      const ny = gap.y / d;
      const push = (2 * k.radius - d) / 2;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
      const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      // kontakt usprawiedliwia wyjazd za linię, ale nie temu, kto go zawinił
      const fault = noteContact(bikes, i, j, closing, cfg);
      if (fault !== i) a.pushed = cfg.rules.pushedExcuse;
      if (fault !== j) b.pushed = cfg.rules.pushedExcuse;
      if (closing <= 0) continue;
      const impulse = ((1 + k.restitution) * closing) / 2;
      const rear = a.distance < b.distance ? a : b;
      for (const [bike, sign] of [[a, -1], [b, 1]] as const) {
        const before = atan2(bike.vy, bike.vx);
        bike.vx += sign * impulse * nx;
        bike.vy += sign * impulse * ny;
        // oś obraca się razem z prędkością, więc samo odbicie nie zmienia uślizgu
        if (hypot(bike.vx, bike.vy) > 3)
          bike.heading = wrapAngle(bike.heading + wrapAngle(atan2(bike.vy, bike.vx) - before));
      }
      if (closing > k.fallSpeed) rear.fallen = true;
      else if (closing > k.wobbleSpeed) {
        const force = (closing - k.wobbleSpeed) / (k.fallSpeed - k.wobbleSpeed);
        for (const bike of [a, b]) {
          if (bike.wobble > 0) continue;
          bike.hitFence = false;
          shake(bike, force, k.wobbleSlow, cfg);
        }
      }
    }
  }
}
