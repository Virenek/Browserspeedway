/** Prawdziwy przekaźnik (workerd z wranglera) i prawdziwe lobby gry, tylko bez przeglądarki. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Lobby } from '../src/online/lobby';
import { createMatch, makeStart, type StartMsg } from '../src/online/match';
import type { PublicRoom } from '../src/online/room';
import { advert, readMeta, type Meta } from '../src/online/wire';
import { createDriver, driverInput } from '../src/sim/ai/driver';
import { raceConfig } from '../src/sim/version';
// @ts-expect-error zwykły JS bez typów
import { startRelay } from './relay-server.mjs';

const ORIGIN = 'https://speedwaygame.pl';
const NodeSocket = globalThis.WebSocket;
const sockets: WebSocket[] = [];
let sent = 0;
let origin = ORIGIN;
/** Przeglądarka sama dopisuje Origin, Node nie. */
class BrowserSocket extends NodeSocket {
  constructor(url: string) {
    super(url, { headers: { Origin: origin } } as never);
    sockets.push(this);
  }
  override send(data: string) {
    sent++;
    super.send(data);
  }
}

let relay: { url: string; stop(): Promise<void> };
let online: typeof import('../src/online/lobby');
let url: string;
const lobbies: Lobby[] = [];

const until = async (what: string, ready: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > end) throw new Error(`Nie doczekaliśmy się: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
};
const create = async (nick = 'Ala') => {
  const l = await online.createRoom(nick, () => {});
  lobbies.push(l);
  return l;
};
const join = async (code: string, nick: string) => {
  const l = await online.joinRoom(code, nick, () => {});
  lobbies.push(l);
  return l;
};
const nicks = (l: Lobby) => l.state.members.map((m) => m.nick).sort().join(' ');

beforeAll(async () => {
  relay = await startRelay();
  url = relay.url;
  vi.stubGlobal('WebSocket', BrowserSocket);
  vi.stubEnv('VITE_RELAY_URL', url);
  online = await import('../src/online/lobby');
}, 60_000);

afterAll(async () => {
  lobbies.forEach((l) => l.leave());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await relay?.stop();
});

describe('pokój przez przekaźnik', () => {
  it('dołączający widzi ustawienia gospodarza, a wiadomości idą do wszystkich poza nadawcą', async () => {
    const a = await create();
    a.configure({ track: 2, level: 2 });
    const b = await join(a.state.code, 'Bo');
    const c = await join(a.state.code, 'Celina');
    await until('troje w pokoju', () => [a, b, c].every((l) => nicks(l) === 'Ala Bo Celina'));
    expect(b.state.settings).toMatchObject({ track: 2, level: 2 });
    expect(b.state.members.find((m) => m.host)?.nick).toBe('Ala');
    const got: string[] = [];
    [a, b, c].forEach((l, i) => l.onMessage((m) => got.push(`${i}:${m.text}`)));
    b.send({ t: 'chat', text: 'hej' });
    await until('wiadomość', () => got.length === 2);
    await new Promise((r) => setTimeout(r, 50));
    expect(got.sort()).toEqual(['0:hej', '2:hej']);
    a.configure({ track: 3 });
    await until('nowy tor u gościa', () => c.state.settings.track === 3);
  });

  it('zły kod i pełny pokój dają zrozumiały błąd', async () => {
    await expect(online.joinRoom('ZZZZZ', 'Bo', () => {})).rejects.toThrow('Nie ma pokoju o takim kodzie.');
    const a = await create();
    a.configure({ max: 2 });
    await join(a.state.code, 'Bo');
    await expect(online.joinRoom(a.state.code, 'Celina', () => {})).rejects.toThrow('Pokój jest pełny.');
  });

  it('wyjście gościa zwalnia miejsce, a wyjście gospodarza zamyka pokój', async () => {
    const a = await create();
    const b = await join(a.state.code, 'Bo');
    const c = await join(a.state.code, 'Celina');
    await until('troje', () => nicks(a) === 'Ala Bo Celina');
    c.leave();
    await until('bez Celiny', () => nicks(a) === 'Ala Bo' && nicks(b) === 'Ala Bo');
    a.leave();
    await until('pokój zamknięty', () => b.state.closed);
  });

  it('po zerwaniu połączenia gracz sam wraca na swoje miejsce', async () => {
    const a = await create();
    const b = await join(a.state.code, 'Bo');
    await until('dwoje', () => nicks(a) === 'Ala Bo');
    const id = b.state.me;
    sockets.at(-1)!.close(); // z zewnątrz, nie przez leave()
    await until('zniknął', () => nicks(a) === 'Ala');
    await until('wrócił', () => nicks(a) === 'Ala Bo');
    expect(a.state.members.find((m) => m.nick === 'Bo')?.id).toBe(id);
    expect(b.state.closed).toBe(false);
  });

  it('gdy telefon zmieni sieć, nowe połączenie przejmuje miejsce, zanim stare wygaśnie', async () => {
    const a = await create();
    await join(a.state.code, 'Bo');
    await until('dwoje', () => nicks(a) === 'Ala Bo');
    let left = false;
    const watch = setInterval(() => (left ||= nicks(a) !== 'Ala Bo'), 1);
    const count = sockets.length;
    const second = new BrowserSocket(sockets.at(-1)!.url); // ten sam gracz, stare połączenie wciąż otwarte
    await until('stare ustąpiło i gracz wrócił', () => sockets.length > count + 1);
    await until('dwoje', () => nicks(a) === 'Ala Bo');
    await new Promise((r) => setTimeout(r, 300));
    clearInterval(watch);
    expect(left).toBe(false);
    second.close();
  });

  it('publiczny pokój jest na liście, dopóki ma wolne miejsce', async () => {
    let rooms: PublicRoom[] = [];
    const stop = online.listPublic((r) => (rooms = r));
    const a = await create('Gospodarz');
    const mine = () => rooms.find((r) => r.code === a.state.code);
    a.configure({ public: true, max: 2, track: 1 });
    await until('wpis na liście', () => mine() !== undefined);
    expect(mine()).toMatchObject({ host: 'Gospodarz', track: 1, max: 2, taken: 1 });
    const b = await join(a.state.code, 'Bo');
    await until('pełny znika', () => mine() === undefined);
    b.leave();
    await until('wraca na listę', () => mine()?.taken === 1);
    a.leave();
    await until('zamknięty znika', () => mine() === undefined);
    stop();
  });

  it('nie wpuszcza obcych stron ani nikogo na cudze miejsce', async () => {
    const a = await create();
    const refused = (path: string) =>
      new Promise<boolean>((resolve) => {
        const ws = new BrowserSocket(url + path);
        ws.onopen = () => (ws.close(), resolve(false));
        ws.onerror = () => resolve(true);
      });
    const other = crypto.randomUUID();
    expect(await refused(`/pokoj/${a.state.code}?id=${a.state.me}&klucz=${other}`)).toBe(true);
    expect(await refused(`/pokoj/${a.state.code}?id=${other}&klucz=${other}`)).toBe(false);
    origin = 'https://obca-strona.pl';
    expect(await refused('/lista')).toBe(true);
    origin = ORIGIN;
  });
});

describe('bieg przez przekaźnik', () => {
  it('czterech graczy kończy cały bieg z identycznym wynikiem', async () => {
    const host = await create('Gracz 1');
    const guests: Lobby[] = [];
    for (const n of [2, 3, 4]) guests.push(await join(host.state.code, `Gracz ${n}`));
    const all = [host, ...guests];
    await until('czworo', () => all.every((l) => l.state.members.length === 4));
    const msg = makeStart(host, 1, 5);
    const heard = Promise.all(guests.map((g) => new Promise<StartMsg>((r) => g.onMessage((m) => m.t === 'start' && r(m)))));
    host.send(msg);
    const cfg = raceConfig('classic', 1);
    const matches = [msg, ...(await heard)].map((m, i) => createMatch(all[i]!, m, cfg)!);
    // każdym jedzie kierowca bota, ale jako zwykłe wejścia człowieka: gra o tym nie wie
    const drivers = matches.map((_, i) => createDriver({ rng: 11 + i }, cfg));
    sent = 0;
    const end = Date.now() + 80_000;
    while (!matches.every((m) => m.session.confirmed())) {
      if (Date.now() > end) throw new Error(`bieg stoi: ${matches.map((m) => m.session.step)}`);
      for (const m of matches) {
        for (let i = 0; i < 4; i++) {
          const s = m.session.state;
          const seen = { ...s, drivers: s.drivers.map((d, b) => (b === m.me ? drivers[b]! : d)) };
          m.tick(driverInput(seen, m.me, cfg));
          expect(m.watch()).toBeNull();
        }
      }
      await new Promise((r) => setTimeout(r));
    }
    expect(host.state.closed).toBe(false);
    expect(matches[0]!.session.state.phase).toBe('finished');
    expect(matches[0]!.session.state.bikes.filter((b) => b.finishTime !== null).length).toBeGreaterThan(1);
    const results = matches.map((m) => JSON.stringify({ step: m.session.step, bikes: m.session.state.bikes }));
    expect(new Set(results).size).toBe(1);
    const perSecond = sent / 4 / (matches[0]!.session.step / 120);
    expect(perSecond).toBeLessThan(12); // tyle paczek na gracza mieści się w darmowym limicie
  }, 90_000);
});

describe('dane od graczy', () => {
  const meta: Meta = {
    id: 'a', nick: 'Ala', joinedAt: 1, host: true, track: 1, level: 1, max: 4, public: true, mode: 'bieg', seats: [],
    match: { heat: 0, score: [0, 0], points: [0, 0, 0, 0] },
  };

  it('nie przepuszcza niczego poza znanymi polami i typami', () => {
    const dirty = { ...meta, id: 'cudze', max: '<img src=x>', extra: 1 };
    expect(readMeta(JSON.stringify(dirty), 'a')).toBeNull();
    expect(readMeta(JSON.stringify({ ...meta, id: 'cudze', extra: 1 }), 'a')).toEqual(meta);
    expect(readMeta(JSON.stringify({ ...meta, match: { heat: 1, score: ['<b>', 0], points: [] } }), 'a')!.match.heat).toBe(0);
    expect(readMeta('{', 'a')).toBeNull();
    expect(readMeta('null', 'a')).toBeNull();
  });

  it('na listę trafia tylko publiczny pokój z wolnym miejscem', () => {
    expect(advert('K7M2Q', [meta])).toMatchObject({ code: 'K7M2Q', host: 'Ala', taken: 1 });
    expect(advert('K7M2Q', [{ ...meta, public: false }])).toBeNull();
    expect(advert('K7M2Q', [meta, meta, meta, meta])).toBeNull();
    expect(advert('K7M2Q', [])).toBeNull();
  });
});
