import { describe, expect, it } from 'vitest';
import type { Lobby } from '../src/online/lobby';
import { createMatch, makeRerun, ridesIn, type StartMsg } from '../src/online/match';
import { HEARTBEAT } from '../src/online/rollback';
import { raceConfig, SIM_VERSION } from '../src/sim/version';
import { foul, spread } from './riding';

const cfg = raceConfig('classic', 1);
const IDLE = { throttle: 0, steer: 0 };
const msg: StartMsg = {
  t: 'start', sim: SIM_VERSION, run: 1, seed: 5, track: 0, level: 1, max: 4,
  slots: [{ id: 'a', nick: 'Ala' }, { id: 'b', nick: 'Bo' }],
};

/** Dwa pokoje w pamięci: wiadomość dochodzi od razu do drugiego, o ile ten słucha sieci. */
function rooms() {
  const listeners: ((m: any) => void)[][] = [[], []];
  const asleep = [false, false];
  const members = [{ id: 'a' }, { id: 'b' }];
  const lobby = (i: number) =>
    ({
      state: { me: members[i]!.id, members },
      send: (m: unknown) => {
        if (!asleep[1 - i]) listeners[1 - i]!.forEach((f) => f(m));
      },
      onMessage: (f: (m: any) => void) => (listeners[i]!.push(f), () => {}),
    }) as unknown as Lobby;
  return { host: createMatch(lobby(0), msg, cfg)!, guest: createMatch(lobby(1), msg, cfg)!, asleep };
}

describe('mecz online', () => {
  it('nie jedziemy z gospodarzem, który ma inną wersję symulacji albo jej nie podaje', () => {
    const lobby = { state: { me: 'b' } } as Lobby;
    const { sim: _, ...old } = msg;
    expect(ridesIn(msg, 'b')).toBe(true);
    for (const other of [{ ...msg, sim: SIM_VERSION + 1 }, { ...msg, sim: SIM_VERSION - 1 }, old as StartMsg]) {
      expect(ridesIn(other, 'b')).toBe(false);
      expect(createMatch(lobby, other, cfg)).toBeNull();
    }
  });

  it('gracz, który zamilkł, po kilku sekundach wypada i dowiaduje się o tym po powrocie', () => {
    const { host, guest, asleep } = rooms();
    const run = (match: typeof host, steps: number) => {
      for (let i = 0; i < steps; i++) (match.tick(IDLE), match.watch());
    };
    for (let i = 0; i < 100; i++) (run(host, 1), run(guest, 1));
    asleep[1] = true; // gość uśpiony: nie liczy i nie słyszy
    run(host, 500);
    const before = host.session.step;
    expect(before).toBeLessThan(200); // czeka
    run(host, 700);
    expect(host.session.step).toBeGreaterThan(before + 500); // pojechał dalej
    asleep[1] = false;
    run(guest, HEARTBEAT + 1); // obudzony wysyła paczkę, gospodarz powtarza, że wypadł
    expect(guest.watch()).toBe('dropped');
  });

  it('dopóki gracz się odzywa, nikt nie wypada', () => {
    const { host, guest } = rooms();
    for (let i = 0; i < 2000; i++) {
      host.tick(IDLE);
      expect(host.watch()).toBeNull();
      guest.tick(IDLE);
      expect(guest.watch()).toBeNull();
    }
  });
});

describe('powtórka online', () => {
  const lobbyOf = (...ids: string[]) => ({ state: { me: 'a', members: ids.map((id) => ({ id })) }, send: () => {}, onMessage: () => () => {} }) as unknown as Lobby;
  /** Gość zajechał drogę gospodarzowi i sędzia przerwał bieg. */
  const stopped = () => {
    const { host } = rooms();
    foul(spread(host.session.state));
    for (let i = 0; i < 400; i++) (host.session.receive({ run: 1, p: 1, upTo: 400, ch: [] }), host.tick({ throttle: 1, steer: 0 }));
    expect(host.session.state.phase).toBe('stopped');
    return host.session.state;
  };

  it('ma te same pola i obsadę, bez winnego, ale winny ogląda', () => {
    const next = makeRerun(lobbyOf('a', 'b'), msg, stopped(), 2, 77);
    expect(next).toMatchObject({ run: 2, seed: 77, slots: msg.slots, max: 4 });
    const first = rooms().host.session.state;
    const again = createMatch(lobbyOf('a', 'b'), next, cfg)!.session.state;
    expect(again.bikes[1]!.absent).toBe(true);
    for (const i of [0, 2, 3]) expect(again.bikes[i]!.y).toBe(first.bikes[i]!.y);
    // druga powtórka też trzyma pola z pierwszego podejścia
    const third = createMatch(lobbyOf('a', 'b'), makeRerun(lobbyOf('a', 'b'), next, again, 3, 78), cfg)!.session.state;
    for (const i of [0, 2, 3]) expect(third.bikes[i]!.y).toBe(first.bikes[i]!.y);
    expect(third.bikes[1]!.absent).toBe(true);
  });

  it('kto wyszedł z pokoju, nie zostaje pod taśmą', () => {
    const state = rooms().host.session.state;
    expect(makeRerun(lobbyOf('a'), msg, state, 2, 77).referee!.out).toEqual([{ bike: 1, as: 'gone' }]);
  });
});
