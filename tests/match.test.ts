import { describe, expect, it } from 'vitest';
import type { Lobby } from '../src/online/lobby';
import { createMatch, type StartMsg } from '../src/online/match';
import { HEARTBEAT } from '../src/online/rollback';
import { raceConfig } from '../src/sim/version';

const cfg = raceConfig('classic', 1);
const IDLE = { throttle: 0, steer: 0 };
const msg: StartMsg = {
  t: 'start', run: 1, seed: 5, track: 0, level: 1, max: 4,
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
