import { describe, expect, it } from 'vitest';
import { addLine, CHAT_KEEP, CHAT_MAX, chatLine, cleanChat } from '../src/online/chat';

const members = [{ id: 'a', nick: 'Ala', joinedAt: 1, host: true }];

describe('czat w pokoju', () => {
  it('czyści tekst i przycina do limitu', () => {
    expect(cleanChat('  start \n za   chwilę ')).toBe('start za chwilę');
    expect(cleanChat('x'.repeat(500))).toHaveLength(CHAT_MAX);
    expect(cleanChat(42)).toBe('');
  });

  it('bierze nick z listy obecnych, a obcych i puste pomija', () => {
    expect(chatLine({ t: 'chat', id: 'a', text: 'gotowi?', nick: 'Ktoś' }, members, 'a')).toEqual({
      nick: 'Ala', text: 'gotowi?', mine: true,
    });
    expect(chatLine({ t: 'chat', id: 'z', text: 'hej' }, members, 'a')).toBeNull();
    expect(chatLine({ t: 'chat', id: 'a', text: '   ' }, members, 'a')).toBeNull();
    expect(chatLine({ t: 'start' }, members, 'a')).toBeNull();
    expect(chatLine({ t: 'chat', id: 'a', text: 'Wyszła nowa wersja gry.', old: true }, members, 'a')).toBeNull();
  });

  it('trzyma tylko ostatnie wiadomości', () => {
    let lines = [] as ReturnType<typeof addLine>;
    for (let i = 0; i < CHAT_KEEP + 5; i++) lines = addLine(lines, { nick: 'Ala', text: String(i), mine: false });
    expect(lines).toHaveLength(CHAT_KEEP);
    expect(lines[0]!.text).toBe('5');
  });
});
