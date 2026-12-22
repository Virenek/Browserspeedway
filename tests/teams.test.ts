import { describe, expect, it } from 'vitest';
import {
  addHeat, arrange, bikePositions, emptyMatch, fieldFor, HEATS, isLocked, isOver, move, swap, teamOf,
} from '../src/online/teams';

const m = (id: string, joinedAt: number, host = false) => ({ id, nick: id, joinedAt, host });

describe('składy', () => {
  it('gospodarz i goście trafiają na przemian do obu drużyn, reszta pól to boty', () => {
    expect(arrange([m('b', 2), m('h', 1, true)], [])).toEqual(['h', null, 'b', null]);
    expect(arrange([m('h', 1, true), m('b', 2), m('c', 3), m('d', 4)], [])).toEqual(['h', 'c', 'b', 'd']);
  });
  it('ustawione miejsca zostają, a po graczu, który wyszedł, zostaje bot', () => {
    expect(arrange([m('h', 1, true), m('c', 3)], ['h', 'c', 'b', null])).toEqual(['h', 'c', null, null]);
  });
  it('gospodarz zamienia dowolne dwa pola, także w pełnym pokoju', () => {
    expect(swap(['h', 'c', 'b', 'd'], 1, 2)).toEqual(['h', 'b', 'c', 'd']);
  });
  it('gracz przechodzi tylko na pole z botem', () => {
    expect(move(['h', null, 'b', null], 'b', 1)).toEqual(['h', 'b', null, null]);
    expect(move(['h', null, 'b', null], 'b', 0)).toEqual(['h', null, 'b', null]);
  });
  it('pola 0–1 to pierwsza drużyna, 2–3 druga', () => {
    expect([0, 1, 2, 3].map(teamOf)).toEqual([0, 0, 1, 1]);
  });
});

describe('bieg meczowy', () => {
  it('motocykle: gospodarz pierwszy, potem ludzie, na końcu boty', () => {
    expect(bikePositions([null, 'b', 'h', null], 'h')).toEqual([2, 1, 0, 3]);
  });
  it('w czterech biegach każdy startuje z każdego pola, a drużyny stoją na przemian', () => {
    for (let pos = 0; pos < 4; pos++)
      expect(new Set([0, 1, 2, 3].map((heat) => fieldFor(heat, pos)))).toHaveProperty('size', 4);
    for (let heat = 0; heat < HEATS; heat++) {
      const a = [fieldFor(heat, 0), fieldFor(heat, 1)].sort();
      expect(a).toEqual(heat % 2 ? [1, 3] : [0, 2]);
    }
  });
});

describe('wynik meczu', () => {
  // motocykle stoją na pozycjach 2, 0, 1, 3; na metę: motocykl 1, 0, 3, motocykl 2 nie dojechał
  const heat = { places: [1, 0, 3, 2], finished: [true, true, false, true], positions: [2, 0, 1, 3] };

  it('liczy 3-2-1 drużynom, kto nie dojechał ma 0', () => {
    const match = addHeat(emptyMatch(), heat);
    expect(match).toEqual({ heat: 1, score: [3, 3], points: [3, 0, 2, 1] });
  });
  it('składy są zablokowane od pierwszego do ostatniego biegu', () => {
    let match = emptyMatch();
    expect(isLocked(match)).toBe(false);
    match = addHeat(match, heat);
    expect([isLocked(match), isOver(match)]).toEqual([true, false]);
    for (let i = 1; i < HEATS; i++) match = addHeat(match, heat);
    expect([isLocked(match), isOver(match)]).toEqual([false, true]);
  });
});
