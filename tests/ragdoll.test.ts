import { describe, expect, it } from 'vitest';
import { createRagdoll, JOINTS, RADIUS, type Pose, type Wall } from '../src/render/ragdoll';

// siedzi na motocyklu jadącym w +x; prawa strona to +z
const at = (x: number, y: number, z = 0) => ({ x, y, z });
const riding: Pose = {
  pelvis: at(-0.2, 0.9), chest: at(0.05, 1.4), head: at(0.15, 1.62),
  shoulderL: at(0.05, 1.33, -0.2), shoulderR: at(0.05, 1.33, 0.2),
  elbowL: at(0.15, 1.05, -0.35), elbowR: at(0.15, 1.05, 0.35),
  handL: at(0.4, 1.1, -0.33), handR: at(0.4, 1.1, 0.33),
  hipL: at(-0.2, 0.86, -0.1), hipR: at(-0.2, 0.86, 0.1),
  kneeL: at(0.18, 0.8, -0.22), kneeR: at(0.18, 0.8, 0.22),
  footL: at(0.1, 0.4, -0.22), footR: at(0.1, 0.4, 0.22),
};
const dist = (p: Pose, a: keyof Pose, b: keyof Pose) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y, p[a].z - p[b].z);

function throwRider(seconds: number, wall?: Wall) {
  const doll = createRagdoll(riding, (j) => at(18, riding[j].y * 2, -1), wall);
  for (let t = 0; t < seconds; t += 1 / 60) doll.step(1 / 60);
  return doll;
}

describe('ragdoll', () => {
  it('leci do przodu, ląduje na torze i się zatrzymuje, nie gubiąc kształtu', () => {
    const doll = throwRider(6);
    const p = doll.points;
    expect(p.pelvis.x).toBeGreaterThan(5);
    expect(p.pelvis.y).toBeLessThan(0.45);
    for (const j of JOINTS) expect(p[j].y).toBeGreaterThanOrEqual(RADIUS[j] - 1e-3);
    for (const [a, b] of [['shoulderL', 'elbowL'], ['elbowR', 'handR'], ['hipL', 'kneeL'], ['kneeR', 'footR'], ['pelvis', 'chest']] as const)
      expect(dist(p, a, b) / dist(riding, a, b)).toBeCloseTo(1, 1);
    const x = p.pelvis.x;
    doll.step(0.1);
    expect(Math.abs(doll.points.pelvis.x - x)).toBeLessThan(0.02);
  });

  it('stawy trzymają się zakresu ruchu w locie i na ziemi', () => {
    for (const [speed, aside, spin] of [[18, -1, 2], [25, 3, 4], [6, -4, 0], [12, 0, -3]]) {
      const doll = createRagdoll(riding, (j) => at(speed! + spin! * (riding[j].y - 0.9) * 4, riding[j].y * 2, aside! + riding[j].z * spin! * 4));
      for (let t = 0; t < 4; t += 1 / 60) {
        doll.step(1 / 60);
        const p = doll.points;
        const dir = (a: keyof Pose, b: keyof Pose) => {
          const v = [p[b].x - p[a].x, p[b].y - p[a].y, p[b].z - p[a].z];
          const l = Math.hypot(...v);
          return v.map((c) => c / l) as [number, number, number];
        };
        const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
        const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
        const up = dir('pelvis', 'chest');
        const across = dir('hipL', 'hipR');
        const front = cross(up, across);
        expect(dot(dir('chest', 'head'), up)).toBeGreaterThan(0.55); // szyja
        for (const s of ['L', 'R'] as const) {
          expect(dot(dir(`hip${s}`, `knee${s}`), front)).toBeGreaterThan(-0.55); // udo w tył
          // kolano nie wygina się do przodu
          const kneecap = cross(across, dir(`hip${s}`, `knee${s}`));
          expect(dot(dir(`knee${s}`, `foot${s}`), kneecap)).toBeLessThan(0.35);
        }
      }
    }
  });

  it('przy bandzie tylko zwalnia: nie odbija się jak piłka i nie przyspiesza', () => {
    const wall: Wall = (p, radius) => (p.x + radius > 4 ? { nx: 1, nz: 0, over: p.x + radius - 4 } : null);
    for (const speed of [8, 16, 25])
      for (const along of [0, 6, 18])
        for (const spin of [-4, 0, 4]) {
          const doll = createRagdoll(riding, (j) => at(speed + spin * (riding[j].y - 0.9) * 4, riding[j].y * 2, along + riding[j].z * spin * 4), wall);
          const centre = () => {
            const mean = (axis: 'x' | 'z') => JOINTS.reduce((sum, j) => sum + doll.points[j][axis], 0) / JOINTS.length;
            return [mean('x'), mean('z')] as const;
          };
          let last = centre();
          let best = Math.hypot(speed + Math.abs(spin), along + 1);
          let back = 0;
          for (let t = 0; t < 4; t += 1 / 60) {
            // liczy się lot, nie drgnięcie w jednej klatce: prędkość z ćwierćsekundowych odcinków
            for (let n = 0; n < 15; n++) doll.step(1 / 60);
            t += 14 / 60;
            const now = centre();
            const v = [(now[0] - last[0]) * 4, (now[1] - last[1]) * 4] as const;
            last = now;
            const s = Math.hypot(...v);
            expect(s, `${speed}/${along}/${spin} t=${t.toFixed(2)}`).toBeLessThan(best + 1.5); // tyle daje samo przewracanie się
            best = Math.min(best, s);
            back = Math.min(back, v[0]);
          }
          expect(back, `odbicie ${speed}/${along}/${spin}`).toBeGreaterThan(-1.5);
        }
  });

  it('nie przelatuje przez bandę', () => {
    const wall: Wall = (p, radius) => (p.x + radius > 4 ? { nx: 1, nz: 0, over: p.x + radius - 4 } : null);
    const p = throwRider(3, wall).points;
    for (const j of JOINTS) expect(p[j].x).toBeLessThanOrEqual(4 - RADIUS[j] + 1e-3);
  });
});
