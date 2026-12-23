import { describe, expect, it } from 'vitest';
import { createLaunch, updateLaunch } from '../src/render/launch';

const DT = 1 / 60;
const gas = { throttle: 1, fallen: false };

/** Czeka pod taśmą, potem jedzie `seconds`; zwraca przebieg. */
function start(seconds: number) {
  const l = createLaunch();
  for (let i = 0; i < 60; i++) updateLaunch(l, 'set', { throttle: 0, fallen: false }, DT);
  const snap = () => ({ pitch: l.pitch, crouch: l.crouch, k: Math.max(l.legs[0].k, l.legs[1].k) });
  const frames = [snap()];
  for (let i = 0; i < seconds / DT; i++) {
    updateLaunch(l, 'racing', gas, DT, () => 0.5);
    frames.push(snap());
  }
  return frames;
}

describe('ruszanie spod taśmy', () => {
  it('unosi przód, składa zawodnika i cofa nogi, a potem wszystko wraca', () => {
    const frames = start(3);
    const peak = Math.max(...frames.map((f) => f.pitch));
    expect(peak).toBeGreaterThan(0.12);
    expect(peak).toBeLessThan(0.25);
    expect(Math.max(...frames.map((f) => f.crouch))).toBeGreaterThan(0.8);
    expect(Math.max(...frames.map((f) => f.k))).toBeGreaterThan(0.6);
    const last = frames.at(-1)!;
    expect(last.pitch).toBeCloseTo(0, 2);
    expect(last.crouch).toBeCloseTo(0, 2);
    expect(last.k).toBeCloseTo(0, 2);
    expect(frames.every((f) => f.pitch >= 0)).toBe(true);
  });

  it('każdy zawodnik rusza inaczej, a nogi nie idą równo', () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const go = () => {
      const l = createLaunch();
      updateLaunch(l, 'set', gas, DT);
      for (let i = 0; i < 30; i++) updateLaunch(l, 'racing', gas, DT, random);
      return l;
    };
    const [a, b] = [go(), go()];
    expect(a.pitch).not.toBeCloseTo(b.pitch, 3);
    expect(a.legs[0].back).not.toBeCloseTo(b.legs[0].back, 3);
    expect(a.legs[0].back).not.toBeCloseTo(a.legs[1].back, 3);
  });

  it('bez gazu nic się nie dzieje, a upadek i falstart zerują', () => {
    const l = createLaunch();
    updateLaunch(l, 'set', gas, DT);
    for (let i = 0; i < 30; i++) updateLaunch(l, 'racing', { throttle: 0, fallen: false }, DT);
    expect(l.pitch).toBe(0);
    expect(l.legs.map((x) => x.k)).toEqual([0, 0]);
    for (let i = 0; i < 30; i++) updateLaunch(l, 'racing', gas, DT);
    updateLaunch(l, 'racing', { throttle: 1, fallen: true }, DT);
    expect([l.pitch, l.crouch, l.legs[0].k, l.legs[1].k]).toEqual([0, 0, 0, 0]);
  });

  it('nie rusza w środku biegu, gdy obraz włącza się po starcie', () => {
    const l = createLaunch();
    for (let i = 0; i < 30; i++) updateLaunch(l, 'racing', gas, DT);
    expect([l.pitch, l.legs[0].k]).toEqual([0, 0]);
  });
});
