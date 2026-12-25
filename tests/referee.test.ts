import { describe, expect, it } from 'vitest';
import { locate } from '../src/sim/track';
import { noteContact, rerunOf } from '../src/sim/referee';
import { createState, DT, standings, step, type Options } from '../src/sim/sim';
import type { Input, State } from '../src/sim/types';
import { cfg, clash, foul, knocked, put, spread, wreck } from './riding';

const GAS: Input = { throttle: 1, steer: 0 };

const racing = (options: Options = {}, players = 4) => spread(createState(cfg, 1, { players, ...options }));

const run = (state: State, seconds: number, input: Input = GAS) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) step(state, state.bikes.map(() => input), cfg);
};

const REFEREE = { referee: { full: true, out: [] } };

describe('kto zawinił', () => {
  it('upadek bez kontaktu to własny błąd', () => {
    const state = racing();
    wreck(state, 0, 0);
    run(state, 0.5);
    expect(state.incidents).toMatchObject([{ rider: 0, cause: 'own', by: null }]);
  });

  it('kto najechał od tyłu i upadł, sam jest sobie winny', () => {
    const state = racing();
    put(state, 0, { x: 2.5, offset: 5, v: 28 });
    put(state, 1, { x: 0, offset: 5, v: 18 });
    run(state, 0.5);
    expect(state.bikes[0]!.fallen).toBe(true);
    expect(state.incidents[0]).toMatchObject({ rider: 0, cause: 'own', by: 1 });
  });

  it('kto zajechał drogę, jest winny upadku tego z tyłu', () => {
    const state = racing();
    put(state, 0, { x: 2.2, offset: 5, v: 27 });
    put(state, 1, { x: 0, offset: 5.3, v: 18, was: 7.5 }); // przed chwilą jechał szerzej
    run(state, 0.5);
    expect(state.incidents[0]).toMatchObject({ rider: 0, cause: 'foul', by: 1, how: 'cut' });
  });

  it('kto zjechał w bok na jadącego obok, jest winny', () => {
    const state = racing();
    put(state, 0, { x: 0.3, offset: 6, v: 20 });
    put(state, 1, { x: 0, offset: 4.9, v: 20, out: 9, was: 2.5 });
    run(state, 0.5);
    expect(state.incidents[0]).toMatchObject({ rider: 0, cause: 'foul', by: 1, how: 'side' });
  });

  it('gdy obaj zjechali do siebie tak samo, nikt nie jest winny', () => {
    const state = racing();
    put(state, 0, { x: 0.3, offset: 6, v: 20, out: -4.5, was: 8 });
    put(state, 1, { x: 0, offset: 4.9, v: 20, out: 4.5, was: 2.9 });
    run(state, 0.5);
    expect(state.incidents[0]).toMatchObject({ rider: 0, cause: 'unclear', by: 1 });
  });
});

describe('kto zawinił: trudniejsze przypadki', () => {
  it('spychany przez dłuższą chwilę nie staje się winnym, więc linię ma wybaczoną', () => {
    const state = racing(REFEREE);
    put(state, 2, { x: -30, offset: 11 });
    put(state, 3, { x: 45, offset: 11 });
    put(state, 0, { x: 38.8, offset: 1.2, v: 22 }); // jedzie prosto, odrobinę z tyłu
    put(state, 1, { x: 38, offset: 2.15, v: 22, out: -2 }); // spycha go do środka
    for (let i = 0; i < 400 && state.bikes[0]!.x > -38; i++)
      step(state, state.bikes.map((_, k) => ({ throttle: 1, steer: k === 1 && i < 10 ? -1 : 0 })), cfg);
    expect(state.bikes[0]!.excluded).toBe(false);

    // tory jazdy obu już się zeszły, ale jadą obok siebie, a nie jeden za drugim
    put(state, 0, { x: 0.5, offset: 2, was: 2.4 });
    put(state, 1, { x: 0, offset: 2.84, was: 3.2 });
    expect(noteContact(state.bikes, 0, 1, 5, cfg)).toBeNull();
  });

  it('lider, który wjechał w tył dublowanemu, jest winny, choć ma więcej okrążeń', () => {
    const state = racing();
    put(state, 0, { x: 2.5, offset: 5, v: 28, lap: 2 });
    put(state, 1, { x: 0, offset: 5, v: 18, lap: 1 });
    run(state, 0.5);
    expect(state.incidents[0]).toMatchObject({ rider: 1, cause: 'foul', by: 0, how: 'rear' });
  });

  it('gdy popchnięty trafi kolejnego, powód jest ten, za który odpowiada pierwszy', () => {
    const { bikes } = (() => {
      const state = racing();
      put(state, 0, { x: 0.3, offset: 6 });
      put(state, 1, { x: 0, offset: 4.9, was: 2.5 }); // zjechał na 0
      put(state, 2, { x: -1.8, offset: 6 }); // jedzie przed 0
      return state;
    })();
    noteContact(bikes, 0, 1, 5, cfg);
    noteContact(bikes, 0, 2, 5, cfg);
    expect(bikes[2]!.contact).toMatchObject({ by: 0, fault: 1, how: 'side' });
  });
});

describe('kto zawinił: wyprzedzanie', () => {
  /** Zawodnik 0 nadjeżdża z tyłu od wewnętrznej, zawodnik 1 jest przed nim. Zwraca winnego i powód. */
  const pass = (x: number, passer: object, ahead: object, lap = 1) => {
    const state = racing();
    put(state, 0, { x: x + 1.4, offset: 5.1, v: 28, lap, ...passer });
    put(state, 1, { x, offset: 5.9, v: 24, lap, ...ahead });
    const fault = noteContact(state.bikes, 0, 1, 5, cfg);
    return [fault, state.bikes[0]!.contact!.how];
  };
  const BEND = -70;
  const STRAIGHT = 0;

  it('w łuku winny jest nadjeżdżający, który zjechał na rywala, choć tamten schodził do środka jak każdy', () => {
    expect(pass(BEND, { was: 3.9, out: 3 }, { was: 7.5, out: -3 })).toEqual([0, 'pass']);
  });

  it('gdy obaj jechali zwykłym torem, a drogi się zeszły, nikt nie jest winny', () => {
    expect(pass(BEND, {}, { was: 7.5, out: -3 })).toEqual([null, null]);
  });

  it('kto zaatakował od wewnętrznej i sam upadł, nie wyklucza tego, w którego wjechał', () => {
    const state = racing(REFEREE);
    put(state, 0, { x: BEND + 2.4, offset: 4.6, v: 31, out: 6, was: 3 }); // wyjeżdża szeroko
    put(state, 1, { x: BEND, offset: 6, v: 23, out: -3, was: 7.5 });
    run(state, 1);
    expect(state.incidents[0]).toMatchObject({ rider: 0, cause: 'own', by: 1 });
    expect(state.bikes[1]!.excluded).toBe(false);
    expect(state.stop).toBeNull();
  });

  it('kto wyprzedził i od razu wjechał przed koło, jest winny, a nie ten, który został z tyłu', () => {
    expect(pass(BEND, { x: BEND - 1.5, offset: 5.5, was: 4.3, behind: 17 }, { offset: 5.9, behind: 12 })).toEqual([0, 'pass']);
  });

  it('kto z przodu nagle rzuca się do środka, w łuku też zajeżdża drogę', () => {
    expect(pass(BEND, {}, { was: 9.5, out: -7 })).toEqual([1, 'cut']);
    expect(pass(STRAIGHT, {}, { was: 7.5, out: -3 })).toEqual([1, 'cut']);
  });

  it('gdy rywal jechał już obok, trzeba mu zostawić miejsce', () => {
    expect(pass(BEND, { x: BEND + 0.3, v: 24 }, { was: 7.5, out: -3 })).toEqual([1, 'side']);
  });

  it('w tłoku pierwszego łuku samo wyprzedzanie nie wystarcza do winy', () => {
    const state = racing();
    put(state, 0, { x: BEND + 1.4, offset: 5.1, v: 28, lap: 0 });
    put(state, 1, { x: BEND, offset: 5.9, v: 24, was: 8.5, out: -3, lap: 0 });
    for (const b of state.bikes) Object.assign(b, { x: -b.x, y: -b.y, vx: -b.vx, vy: -b.vy, nextGate: 1 });
    expect(noteContact(state.bikes, 0, 1, 5, cfg)).toBeNull();
  });
});

describe('decyzja sędziego', () => {
  it('po faulu przerywa bieg, a w powtórce nie ma winnego, za to poszkodowany jedzie', () => {
    const state = racing(REFEREE);
    foul(state);
    run(state, 0.5);
    expect(state.phase).toBe('racing'); // chwila na wytracenie prędkości, żeby było widać, co się stało
    run(state, 2);
    expect(state.phase).toBe('stopped');
    expect(state.stop!.incident).toMatchObject({ rider: 0, cause: 'foul', by: 1 });
    expect(rerunOf(state)).toEqual({ full: true, out: [{ bike: 1, as: 'excluded' }] });
  });

  it('po przerwaniu nikt nie traci miejsca w powtórce, choćby się jeszcze przewrócił', () => {
    const state = racing(REFEREE);
    foul(state);
    run(state, 0.5);
    wreck(state, 3, -20);
    run(state, 2);
    expect(state.bikes[3]!.fallen).toBe(true);
    expect(rerunOf(state).out).toEqual([{ bike: 1, as: 'excluded' }]);
  });

  it('własny upadek nie przerywa biegu, ale odbiera udział w późniejszej powtórce', () => {
    const state = racing(REFEREE);
    wreck(state, 2, -20);
    run(state, 0.5);
    expect(state.bikes[2]!.fallen).toBe(true);
    expect(state.stop).toBeNull();
    foul(state);
    run(state, 2.5);
    expect(rerunOf(state).out).toEqual([{ bike: 1, as: 'excluded' }, { bike: 2, as: 'fallen' }]);
  });

  it('bez jasnej winy powtarza bieg w pełnej obsadzie, ale tylko raz', () => {
    const state = racing(REFEREE);
    clash(state);
    run(state, 2.5);
    expect(state.phase).toBe('stopped');
    expect(rerunOf(state)).toEqual({ full: false, out: [] });
  });

  it('za drugim razem bez jasnej winy bieg trwa, a leżący dostaje miejsce, które miał', () => {
    const state = racing({ referee: { full: false, out: [] } });
    put(state, 2, { x: -15, offset: 3 }); // z przodu
    put(state, 3, { x: 25, offset: 9 }); // z tyłu
    clash(state);
    run(state, 0.6);
    expect(state.phase).toBe('racing');
    expect(state.bikes[0]!.fallen).toBe(true);
    expect(standings(state)).toEqual([2, 1, 0, 3]);
  });

  it('dwaj leżący z zaliczonym miejscem zostają w kolejności, w której jechali', () => {
    const state = racing({ referee: { full: false, out: [] } });
    put(state, 2, { x: -30, offset: 3 });
    put(state, 1, { x: 12, offset: 5 });
    put(state, 3, { x: 30, offset: 3 });
    knocked(state, 0, -10, 1);
    run(state, 0.5);
    knocked(state, 1, 2, 3);
    run(state, 0.5);
    expect(standings(state)).toEqual([2, 0, 1, 3]);
    expect([0, 1].map((i) => state.bikes[i]!.placed)).toEqual([1, 2]); // to widzi zawodnik
  });

  it('gdy obaj upadną w tej samej chwili bez jasnej winy, obaj jadą w powtórce', () => {
    const state = racing(REFEREE);
    knocked(state, 0, 0, 1);
    knocked(state, 1, -12, 0);
    run(state, 0.5);
    expect(state.bikes.map((b) => b.fallen)).toEqual([true, true, false, false]);
    expect(rerunOf(state)).toEqual({ full: false, out: [] });
  });

  it('gdy w tej samej chwili jest faul i kontakt bez winnego, rozstrzyga faul', () => {
    const state = racing(REFEREE);
    knocked(state, 0, 0, 2);
    knocked(state, 1, -12, 3, 'side');
    run(state, 0.5);
    expect(state.stop!.incident).toMatchObject({ rider: 1, by: 3 });
    expect(rerunOf(state)).toEqual({ full: true, out: [{ bike: 3, as: 'excluded' }] });
  });

  it('wykluczony traci miejsce, które sędzia wcześniej mu zaliczył', () => {
    const state = racing({ referee: { full: false, out: [] } });
    put(state, 2, { x: -30, offset: 3, lap: 3 });
    put(state, 3, { x: 30, offset: 3, lap: 3 });
    put(state, 0, { x: 10, offset: 6, lap: 3 });
    knocked(state, 1, -10, 0, null, 3);
    run(state, 0.5);
    expect(state.bikes[1]!.placed).toBe(1);
    knocked(state, 0, 0, 1, 'side', 3);
    run(state, 0.5);
    expect(state.bikes[1]).toMatchObject({ excluded: true, placed: null });
    expect(standings(state)).toEqual([2, 0, 3, 1]);
  });

  it('faul na ostatnim okrążeniu nie cofa biegu: winny odpada, poszkodowany zachowuje miejsce', () => {
    const state = racing(REFEREE);
    put(state, 2, { x: -15, offset: 3, lap: 3 });
    put(state, 3, { x: 25, offset: 9, lap: 3 });
    foul(state, 3);
    run(state, 0.6);
    expect(state.phase).toBe('racing');
    expect(state.bikes[1]!.excluded).toBe(true);
    expect(standings(state)).toEqual([2, 0, 3, 1]);
  });

  it('nie przerywa, gdy w powtórce nie jechałby żaden człowiek albo tylko jeden zawodnik', () => {
    const bots = racing(REFEREE, 2);
    bots.drivers[0] = bots.drivers[2]!; // zawodnik 1 to jedyny człowiek i to on fauluje
    foul(bots);
    run(bots, 0.5);
    expect(bots.stop).toBeNull();
    expect(bots.bikes[1]!.excluded).toBe(true);

    const duel = racing({ ...REFEREE, opponents: 1 }, 2);
    foul(duel);
    run(duel, 3);
    expect(duel.phase).toBe('finished');
    expect(standings(duel)).toEqual([0, 1]);
  });

  it('bez sędziego upadek niczego nie zmienia', () => {
    const state = racing();
    foul(state);
    run(state, 0.6);
    expect(state.bikes[0]!.fallen).toBe(true);
    expect(state.phase).toBe('racing');
    expect(state.bikes[1]!.excluded).toBe(false);
  });
});

describe('powtórka bez wykluczonego', () => {
  const options: Options = { players: 2, referee: { full: true, out: [{ bike: 1, as: 'excluded' }, { bike: 3, as: 'fallen' }] } };

  it('pozostali stoją na tych samych polach, wykluczonych nie ma na torze', () => {
    const before = createState(cfg, 1, { players: 2, lineup: 7 });
    const state = createState(cfg, 99, { ...options, lineup: 7 });
    for (const i of [0, 2]) expect(state.bikes[i]).toMatchObject({ x: before.bikes[i]!.x, y: before.bikes[i]!.y, absent: false });
    expect(state.bikes[1]).toMatchObject({ absent: true, excluded: true });
    expect(state.bikes[3]).toMatchObject({ absent: true, fallen: true });
    expect(locate(cfg, state.bikes[1]!.x, state.bikes[1]!.y).offset).toBeLessThan(-10);
  });

  it('gaz wykluczonego to nie falstart, a po falstarcie wykluczeni się nie zmieniają', () => {
    const state = createState(cfg, 1, options);
    step(state, [{ throttle: 0, steer: 0 }, GAS], cfg);
    expect(state.phase).toBe('ready');
    step(state, [GAS, GAS], cfg);
    expect(state.phase).toBe('falseStart');
    expect(state.offender).toBe(0);
    expect(rerunOf(state)).toEqual(options.referee);
  });

  it('bieg kończy się, gdy dojadą ci, którzy jadą', () => {
    const state = createState(cfg, 1, { ...options, autopilot: true });
    while (state.phase !== 'finished') step(state, [], cfg);
    expect(state.bikes.map((b) => b.finishTime !== null)).toEqual([true, false, true, false]);
    expect(standings(state).slice(0, 2).sort()).toEqual([0, 2]);
  });
});
