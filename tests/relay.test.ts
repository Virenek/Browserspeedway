/** Prawdziwy przekaźnik (workerd z wranglera) i prawdziwe lobby gry, tylko bez przeglądarki. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Lobby } from '../src/online/lobby';
import { createMatch, makeStart, type StartMsg } from '../src/online/match';
import { makeCode, type PublicRoom } from '../src/online/room';
import { advert, readMeta, type Meta } from '../src/online/wire';
import { createDriver, driverInput } from '../src/sim/ai/driver';
import { DT } from '../src/sim/sim';
import { raceConfig, SIM_VERSION } from '../src/sim/version';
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

describe('różne wersje gry przez przekaźnik', () => {
  /** Karta z tą samą grą zbudowaną z inną wersją symulacji. */
  const build = async (sim: number) => {
    vi.resetModules();
    vi.doMock('../src/sim/version', async (load) => ({ ...(await load<object>()), SIM_VERSION: sim }));
    const card = { ...(await import('../src/online/lobby')), ...(await import('../src/online/match')) };
    vi.doUnmock('../src/sim/version');
    return card;
  };
  const keep = async (l: Promise<Lobby>) => (lobbies.push(await l), lobbies.at(-1)!);
  /** Karta sprzed numerów wersji: zwykły UUID, a z wiadomości pokazuje tylko czat. */
  const oldCard = async (code: string, host: boolean) => {
    const id = crypto.randomUUID();
    const ws = new BrowserSocket(`${url}/pokoj/${code}?id=${id}&klucz=${crypto.randomUUID()}`);
    const card = { id, metas: [] as Meta[], heard: [] as any[], close: () => ws.close() };
    ws.onmessage = ({ data }) => {
      if (data[0] === '=') card.metas = JSON.parse(data.slice(1));
      else card.heard.push(JSON.parse(data.slice(1)));
    };
    await until('połączenie', () => ws.readyState === ws.OPEN);
    const match = { heat: 0, score: [0, 0], points: [0, 0, 0, 0] };
    ws.send(`=${JSON.stringify({ id, nick: 'Stara', joinedAt: 1, host, track: 0, level: 1, max: 4, public: false, mode: 'bieg', seats: [], match })}`);
    await until('jest w pokoju', () => card.metas.some((m) => m.id === id));
    return card;
  };
  const slots = (l: Lobby) => makeStart(l, 1, 5).slots.map((s) => s.nick);

  it('zgodne wersje dostają pola i jadą', async () => {
    const a = await create();
    const b = await join(a.state.code, 'Bo');
    await until('dwoje', () => nicks(a) === 'Ala Bo');
    expect([a.state.update, b.state.update]).toEqual([null, null]);
    const msg = makeStart(a, 1, 5);
    expect(createMatch(b, msg, raceConfig('classic', 1))).not.toBeNull();
  });

  it('gość ze starszą wersją nie wchodzi do pokoju, tylko dowiaduje się o nowej', async () => {
    const a = await create();
    const older = await build(SIM_VERSION - 1);
    await expect(older.joinRoom(a.state.code, 'Bo', () => {})).rejects.toBeInstanceOf(older.Outdated);
    expect(nicks(a)).toBe('Ala');
    expect(a.state.others).toEqual([]);
    // także z pełnego pokoju: sama informacja o braku miejsc ukryłaby, że trzeba odświeżyć grę
    a.configure({ max: 2 });
    await join(a.state.code, 'Celina');
    await until('dwoje', () => nicks(a) === 'Ala Celina');
    await expect(older.joinRoom(a.state.code, 'Bo', () => {})).rejects.toBeInstanceOf(older.Outdated);
  });

  it('gospodarz ze starszą wersją wraca po odświeżeniu pod ten sam kod, z ustawieniami, a potem goście', async () => {
    const newer = await build(SIM_VERSION + 1);
    const a = await create();
    a.configure({ track: 3, max: 3, mode: 'mecz', seats: [null, null, null, a.state.me] });
    const { code } = a.state;
    const b = await join(code, 'Bo');
    const c = await keep(newer.joinRoom(code, 'Celina', () => {}));
    await until('gospodarz wie o nowej wersji', () => a.state.update === 'me');
    expect([b.state.update, c.state.update]).toEqual(['host', 'host']);
    expect(slots(a).sort()).toEqual(['Ala', 'Bo']);
    expect(newer.createMatch(c, makeStart(a, 1, 5), raceConfig('classic', 1))).toBeNull();

    const back = JSON.parse(JSON.stringify(a.pause())); // tyle zostaje w pamięci karty
    await new Promise((r) => setTimeout(r, 3500)); // strona wczytuje się dłużej, niż czekamy na zgubiony zasięg
    expect([b.state.closed, c.state.closed]).toEqual([false, false]);
    const a2 = await keep(newer.returnToRoom(back, () => {}));
    expect(a2.state).toMatchObject({ code, settings: { track: 3, max: 3, mode: 'mecz' } });
    expect(a2.state.settings.seats[3]).toBe(a2.state.me);
    await until('Celina jedzie, a Bo ma się odświeżyć', () => c.state.update === 'others' && b.state.update === 'me');
    expect(nicks(c)).toBe('Ala Celina');

    const b2 = await keep(newer.returnToRoom(b.pause(), () => {}));
    await until('wszyscy razem', () => [a2, b2, c].every((l) => nicks(l) === 'Ala Bo Celina' && l.state.update === null));
  }, 20_000);

  it('karta bez numeru wersji nie dostaje pola, a o nowej wersji czyta na czacie', async () => {
    const a = await create();
    const old = await oldCard(a.state.code, false);
    await until('gospodarz ją widzi', () => a.state.update === 'others');
    expect(slots(a)).toEqual(['Ala']);
    await until('wiadomość', () => old.heard.length > 0);
    expect(old.heard[0]).toMatchObject({ t: 'chat', id: a.state.me, text: expect.stringContaining(a.state.code) });
    expect(old.metas.some((m) => m.id === a.state.me)).toBe(true); // bez tego czat pominąłby nadawcę
    a.configure({ track: 1 });
    await until('nowe ustawienia', () => old.metas.some((m) => m.track === 1));
    expect(old.heard).toHaveLength(1);
    old.close();
  });

  it('do gospodarza bez numeru wersji nie wchodzimy, ale zostawiamy mu wiadomość na czacie', async () => {
    const code = makeCode();
    const old = await oldCard(code, true);
    await expect(online.joinRoom(code, 'Bo', () => {})).rejects.toThrow('Gospodarz ma starszą wersję gry.');
    await until('wiadomość', () => old.heard.length > 0);
    expect(old.heard[0]).toMatchObject({ t: 'chat', text: expect.stringContaining('Wyszła nowa wersja gry.') });
    await until('nie zajmujemy pola', () => old.metas.length === 1);
    old.close();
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
    const STEPS = 4; // kroków biegu na obrót pętli
    let idle = 0; // obroty pętli z rzędu, w których wszyscy czekali na sieć
    while (!matches.every((m) => m.session.confirmed())) {
      if (Date.now() > end) throw new Error(`bieg stoi: ${matches.map((m) => m.session.step)}`);
      idle++;
      for (const m of matches) {
        for (let i = 0; i < STEPS; i++) {
          const s = m.session.state;
          const seen = { ...s, drivers: s.drivers.map((d, b) => (b === m.me ? drivers[b]! : d)) };
          if (m.tick(driverInput(seen, m.me, cfg))) idle = 0;
          expect(m.watch()).toBeNull();
        }
      }
      // bieg liczy się tu szybciej niż w grze, a cisza przez 5 s kroków znaczy, że gracz wypadł.
      // Gdy wszyscy czekają na sieć dłużej niż zwykle (10 obrotów), kroki idą więc w tempie gry;
      // inaczej test padałby po przerwie w sieci krótszej niż pół sekundy.
      await new Promise((r) => setTimeout(r, idle > 10 ? STEPS * DT * 1000 : 0));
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
