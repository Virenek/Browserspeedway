import { describe, expect, it } from 'vitest';
import { createJolt, hitSide, updateJolt, type Jolt } from '../src/render/jolt';
import { createBike } from '../src/sim/bike';

const DT = 1 / 60;

/** Dwa motocykle jadące na wschód; drugi po prawej (na południe) i właśnie doszło do kontaktu. */
function contact(shake = 1) {
  const me = createBike(0, 0, 0);
  const rival = createBike(0, -0.8, 0);
  me.wobble = 0.6;
  me.shake = shake;
  return { me, rival };
}

function run(j: Jolt, seconds: number, me = contact().me, rival = contact().rival) {
  const roll: number[] = [];
  for (let t = 0; t < seconds; t += DT) {
    updateJolt(j, me, [me, rival], 0.25, DT);
    me.wobble = Math.max(0, me.wobble - DT);
    roll.push(j.roll.x);
  }
  return roll;
}

describe('animacja zderzenia', () => {
  it('poznaje stronę kontaktu; banda jest zawsze z prawej', () => {
    const { me, rival } = contact();
    expect(hitSide(me, [me, rival])).toBe(1);
    expect(hitSide(rival, [me, rival])).toBe(-1);
    me.hitFence = true;
    expect(hitSide(me, [me])).toBe(1);
  });

  it('odpycha od rywala, raz kontruje i gaśnie, bez skoku na starcie', () => {
    const { me, rival } = contact();
    const roll = run(createJolt(), 2, me, rival);
    const min = Math.min(...roll);
    const max = Math.max(...roll);
    expect(Math.abs(roll[0]!)).toBeLessThan(0.08); // jedna klatka to nie skok
    expect(min).toBeLessThan(-0.2);
    expect(min).toBeGreaterThan(-0.3);
    expect(max).toBeGreaterThan(0.05);
    expect(max).toBeLessThan(-min / 2);
    expect(Math.abs(roll.at(-1)!)).toBeLessThan(0.01);
  });

  it('słabszy kontakt rusza mniej', () => {
    const weak = contact(0);
    const strong = contact(1);
    expect(Math.min(...run(createJolt(), 1, weak.me, weak.rival))).toBeGreaterThan(
      Math.min(...run(createJolt(), 1, strong.me, strong.rival)) / 2,
    );
  });

  it('obrót osi z symulacji zaczyna od poprzedniego kierunku i szybko go dogania', () => {
    const { me, rival } = contact();
    const j = createJolt();
    updateJolt(j, me, [me, rival], 0.25, 0);
    expect(j.yaw).toBeCloseTo(0.25); // tyle, o ile shake() odjął z heading
    run(j, 0.5, me, rival);
    expect(Math.abs(j.yaw)).toBeLessThan(0.001);
  });

  it('upadek czyści animację', () => {
    const { me, rival } = contact();
    const j = createJolt();
    run(j, 0.1, me, rival);
    me.fallen = true;
    updateJolt(j, me, [me, rival], 0.25, DT);
    expect(j).toEqual(createJolt());
  });
});
