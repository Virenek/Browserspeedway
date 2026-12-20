import { describe, expect, it } from 'vitest';
import { ALPHABET, CODE_LENGTH, makeCode, parseCode, seatsFor, type Member } from '../src/online/room';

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
