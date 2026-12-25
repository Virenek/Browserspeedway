import { describe, expect, it } from 'vitest';
import { flagSignals } from '../src/render/flags';
import type { Bike, Phase, State } from '../src/sim/types';

const LAPS = 4;
const LENGTH = 400;

const bike = (distance: number, more: Partial<Bike> = {}) =>
  ({ distance, lapTimes: Array(Math.max(0, Math.floor(distance / LENGTH))).fill(18), fallen: false, excluded: false, finishTime: null, ...more }) as Bike;

const signals = (bikes: Bike[], phase: Phase = 'racing', offender: number | null = null) =>
  flagSignals({ phase, bikes, offender } as State, LAPS, LENGTH);

describe('flagi sędziów', () => {
  it('przez pierwsze okrążenia nic nie pokazują', () => {
    expect(signals([bike(100), bike(90)]).starter).toBe('none');
    expect(signals([bike(810), bike(790)]).starter).toBe('none');
  });

  it('kierownik startu daje ostatnie okrążenie, gdy lider dojeżdża do linii przed nim', () => {
    expect(signals([bike(1170), bike(1100)]).starter).toBe('lastLap');
    expect(signals([bike(1225), bike(1190)]).starter).toBe('lastLap');
    expect(signals([bike(1400), bike(1350)]).starter).toBe('none');
  });

  it('szachownica czeka na lidera na mecie i zostaje do końca biegu', () => {
    expect(signals([bike(1570), bike(1500)]).starter).toBe('finish');
    expect(signals([bike(1700), bike(1560)]).starter).toBe('finish');
    expect(signals([bike(1700), bike(1700)], 'finished').starter).toBe('finish');
  });

  it('lider to ten, kto jeszcze jedzie', () => {
    expect(signals([bike(1180, { fallen: true }), bike(700)]).starter).toBe('none');
  });

  it('sędzia przerywa bieg: czerwone flagi i tarcza winnego, a bez winnego bez tarczy', () => {
    const stop = (cause: 'foul' | 'unclear') =>
      flagSignals({ phase: 'racing', bikes: [bike(500), bike(505)], offender: null, stop: { incident: { rider: 0, cause, by: 1, how: null } } } as unknown as State, LAPS, LENGTH);
    expect(stop('foul')).toEqual({ starter: 'red', red: true, disc: 1 });
    expect(stop('unclear')).toEqual({ starter: 'red', red: true, disc: null });
  });

  it('falstart przerywa bieg: czerwone flagi i tarcza w kolorze sprawcy', () => {
    const s = signals([bike(0), bike(0)], 'falseStart', 1);
    expect(s).toEqual({ starter: 'red', red: true, disc: 1 });
  });

  it('wykluczenie w biegu to tarcza, ale bieg trwa, więc bez czerwonych flag', () => {
    const s = signals([bike(500), bike(480, { excluded: true })]);
    expect(s).toEqual({ starter: 'none', red: false, disc: 1 });
  });
});
