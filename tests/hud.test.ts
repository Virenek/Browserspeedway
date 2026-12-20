import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../src/sim/config';
import { createState } from '../src/sim/sim';
import { chasers, createGaps } from '../src/ui/gaps';

const cfg = defaultConfig();

describe('różnice czasowe', () => {
  /** Zawodnik 0 i 1 jadą po 20 m/s, rywal z podaną przewagą w metrach. */
  const race = (lead: number) => {
    const state = createState(cfg, 1);
    state.phase = 'racing';
    state.tapeUpAt = 0;
    const gaps = createGaps();
    const [me, rival] = [state.bikes[0]!, state.bikes[1]!];
    me.distance = 0;
    rival.distance = lead;
    gaps.update(state);
    for (let i = 1; i <= 600; i++) {
      state.time = i / 60;
      me.distance = 20 * state.time;
      rival.distance = lead + 20 * state.time;
      gaps.update(state);
    }
    return gaps.to(state, 1);
  };

  it('rywal 10 m z przodu to pół sekundy przewagi', () => {
    expect(race(10)).toBeCloseTo(0.5, 2);
  });

  it('rywal z tyłu ma wartość ujemną', () => {
    expect(race(-6)).toBeCloseTo(-0.3, 2);
  });
});

describe('rywale za plecami', () => {
  const at = (x: number, y: number) => {
    const state = createState(cfg, 1);
    const [me, rival] = [state.bikes[0]!, state.bikes[1]!];
    Object.assign(me, { x: 0, y: 0, vx: 20, vy: 0 });
    Object.assign(rival, { x, y });
    state.bikes.length = 2;
    return chasers(state);
  };

  it('pokazuje bliskiego z tyłu wraz ze stroną', () => {
    expect(at(-4, 2)[0]).toMatchObject({ rider: 1, side: 2 });
    expect(at(-4, -2)[0]!.side).toBe(-2);
  });

  it('pomija tych z przodu i daleko z tyłu', () => {
    expect(at(4, 0)).toEqual([]);
    expect(at(-30, 0)).toEqual([]);
  });
});
