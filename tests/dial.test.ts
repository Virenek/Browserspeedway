import { describe, expect, it } from 'vitest';
import { engineRpm } from '../src/game/engine';
import { defaultConfig } from '../src/sim/config';
import { createState } from '../src/sim/sim';
import { angle, REVS, shownRpm, SPEED } from '../src/ui/dial';

const bike = () => createState(defaultConfig(), 1).bikes[0]!;

describe('zegar', () => {
  it('wskazówka idzie od początku do końca skali i dalej nie wychodzi', () => {
    expect(angle(SPEED, 0)).toBe(-130);
    expect(angle(SPEED, 70)).toBe(0);
    expect(angle(SPEED, 500)).toBe(130);
    expect(angle(REVS, -1)).toBe(-90);
  });

  it('obroty rosną z gazem, prędkością i uślizgiem, ale mieszczą się na skali', () => {
    const b = bike();
    const idle = engineRpm(b);
    b.throttle = 1;
    const gas = engineRpm(b);
    b.vx = 30;
    b.vy = 0;
    const fast = engineRpm(b);
    b.slip = -2;
    const sliding = engineRpm(b);
    expect(idle).toBeCloseTo(2500);
    expect(gas).toBeGreaterThan(idle);
    expect(fast).toBeGreaterThan(gas);
    expect(sliding).toBeGreaterThan(fast);
    expect(sliding).toBeLessThanOrEqual(REVS.max * 1000);
  });

  it('pod taśmą silnik jest na obrotach, a po upadku i wykluczeniu gaśnie', () => {
    const b = bike();
    expect(shownRpm(b, 'set')).toBeGreaterThan(shownRpm(b, 'racing'));
    b.fallen = true;
    expect(shownRpm(b, 'racing')).toBe(0);
    b.fallen = false;
    b.excluded = true;
    expect(shownRpm(b, 'racing')).toBe(0);
  });
});
