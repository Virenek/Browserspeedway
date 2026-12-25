import { describe, expect, it } from 'vitest';
import type { Lobby, LobbyState } from '../src/online/lobby';
import { ALPHABET, CODE_LENGTH, makeCode, parseCode, playerId, seatsFor, simOf, splitByVersion, whoUpdates, type Member } from '../src/online/room';
import { emptyMatch } from '../src/online/teams';
import { lobbyHtml, parseComeback } from '../src/ui/room';

const member = (id: string, joinedAt: number, host = false): Member => ({ id, nick: `Gracz ${id}`, joinedAt, host });

describe('kod pokoju', () => {
  it('ma 5 znaków bez mylących liter i cyfr', () => {
    for (const bad of 'O0I1L') expect(ALPHABET).not.toContain(bad);
    const code = makeCode(() => 0.999999);
    expect(code).toHaveLength(CODE_LENGTH);
    expect([...code].every((c) => ALPHABET.includes(c))).toBe(true);
  });

  it('różne losowania dają różne kody', () => {
    let n = 0;
    const codes = new Set(Array.from({ length: 20 }, () => makeCode(() => ((n += 0.0371) % 1))));
    expect(codes.size).toBeGreaterThan(10);
  });

  it('wpisany kod przyjmuje małe litery, spacje i myślniki', () => {
    expect(parseCode(' ab-c d2 ')).toBe('ABCD2');
    expect(parseCode('abcd')).toBeNull();
    expect(parseCode('ABCD0')).toBeNull();
    expect(parseCode('ABCDEF')).toBeNull();
  });
});

describe('wersje gry w pokoju', () => {
  const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/; // taki identyfikator przyjmuje przekaźnik
  /** `sim` 0: karta sprzed numerów wersji, czyli zwykły UUID */
  const player = (nick: string, sim: number, host = false): Member => {
    const uuid = crypto.randomUUID();
    return { id: sim ? playerId(uuid, sim) : uuid, nick, joinedAt: 1, host };
  };
  const nicks = (list: Member[]) => list.map((m) => m.nick);
  /** Ekran pokoju oczami gracza `me`. */
  const screen = (list: Member[], me: Member) => {
    const state: LobbyState = {
      code: 'K7M2Q', me: me.id, ...splitByVersion(list, simOf(me.id)), update: whoUpdates(list, me.id), closed: false,
      settings: { track: 0, level: 1, max: 4, public: false, mode: 'bieg', seats: [], match: emptyMatch() },
    };
    return lobbyHtml({ state } as Lobby);
  };

  it('identyfikator niesie numer wersji, a zwykły UUID znaczy brak numeru', () => {
    for (const sim of [1, 4, 300, 4095]) {
      const id = playerId(crypto.randomUUID(), sim);
      expect(id).toMatch(UUID);
      expect(simOf(id)).toBe(sim);
    }
    for (let i = 0; i < 100; i++) expect(simOf(crypto.randomUUID())).toBe(0);
    expect(playerId(crypto.randomUUID(), 4)).not.toBe(playerId(crypto.randomUUID(), 4));
  });

  it('zgodne wersje jadą razem i nie widzą komunikatu', () => {
    const [ala, bo] = [player('Ala', 4, true), player('Bo', 4)];
    expect(splitByVersion([ala, bo], 4)).toEqual({ members: [ala, bo], others: [] });
    expect(whoUpdates([ala, bo], ala.id)).toBeNull();
    expect(screen([ala, bo], ala)).toContain('data-key="start"');
    for (const me of [ala, bo]) expect(screen([ala, bo], me)).not.toMatch(/wersj|data-refresh/);
  });

  it('gospodarz ze starszą wersją może odświeżyć grę, ale nikt nie zabiera mu Start', () => {
    const [ala, bo, nowy] = [player('Ala', 4, true), player('Bo', 4), player('Nowy', 5)];
    const all = [ala, bo, nowy];
    expect(nicks(splitByVersion(all, 5).members)).toEqual(['Ala', 'Bo']);
    expect(all.map((m) => whoUpdates(all, m.id))).toEqual(['me', 'host', 'host']);
    expect(screen(all, ala)).toMatch(/Wyszła nowa wersja gry.*data-refresh/s);
    expect(screen(all, ala)).toContain('data-key="start"');
    expect(screen(all, nowy)).toContain('Gospodarz ma starszą wersję gry.');
    expect(screen(all, nowy)).not.toContain('data-refresh');
  });

  it('gość ze starszą wersją nie dostaje pola, tylko odświeżenie', () => {
    const [ala, bo, ola] = [player('Ala', 5, true), player('Bo', 4), player('Ola', 5)];
    const all = [ala, bo, ola];
    expect(nicks(splitByVersion(all, 4).members)).toEqual(['Ala', 'Ola']);
    expect(screen(all, bo)).toMatch(/Wyszła nowa wersja gry.*data-refresh/s);
    expect(screen(all, ala)).toContain('muszą ją odświeżyć: Bo');
    expect(screen(all, ala)).toContain('data-key="start"');
  });

  it('karta bez numeru wersji też nie jedzie', () => {
    const [ala, stara] = [player('Ala', 4, true), player('Stara <b>', 0)];
    expect(nicks(splitByVersion([ala, stara], 4).members)).toEqual(['Ala']);
    expect(screen([ala, stara], ala)).toContain('muszą ją odświeżyć: Stara &#60;b&#62;');
  });

  it('powrót po odświeżeniu czyta tylko zapis, który rozumie', () => {
    const back = { code: 'K7M2Q', nick: 'Ala', host: { id: 'a', settings: { seats: ['a', null] } } };
    expect(parseComeback(JSON.stringify(back))).toEqual(back);
    expect(parseComeback('{"code":"K7M2Q","nick":"Bo"}')).toEqual({ code: 'K7M2Q', nick: 'Bo' });
    const broken = [null, '', '{', 'null', '7', '{"code":"K7M2Q"}', '{"code":"K7M2Q","nick":7}', '{"code":"K7M2Q","nick":"Ala","host":{}}'];
    for (const text of broken) expect(parseComeback(text)).toBeNull();
  });

  it('bez gospodarza nikt nie ma czego odświeżać', () => {
    const [bo, nowy] = [player('Bo', 4), player('Nowy', 5)];
    expect(whoUpdates([bo, nowy], bo.id)).toBeNull();
    expect(nicks(splitByVersion([bo, nowy], 4).members)).toEqual(['Bo']);
  });
});

describe('miejsca w pokoju', () => {
  it('gospodarz pierwszy, potem według czasu dołączenia, wolne pola zajmują boty', () => {
    const { seats, waiting } = seatsFor([member('b', 20), member('a', 10, true), member('c', 15)], 4);
    expect(seats.map((s) => s.kind)).toEqual(['player', 'player', 'player', 'bot']);
    expect(seats.map((s) => s.id)).toEqual(['a', 'c', 'b', undefined]);
    expect(waiting).toEqual([]);
  });

  it('nadmiarowi gracze czekają, a limit mieści się w 2–4', () => {
    const many = [member('a', 1, true), member('b', 2), member('c', 3)];
    expect(seatsFor(many, 2)).toMatchObject({ seats: [{ id: 'a' }, { id: 'b' }], waiting: [{ id: 'c' }] });
    expect(seatsFor(many, 9).seats).toHaveLength(4);
    expect(seatsFor(many, 0).seats).toHaveLength(2);
  });
});
