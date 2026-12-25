/** Czat w pokoju: wiadomości idą tym samym kanałem co reszta i nigdzie nie są zapisywane. */
import type { Member } from './room';

export const CHAT_MAX = 120; // znaków
export const CHAT_KEEP = 50; // ostatnich wiadomości

export interface ChatLine {
  nick: string;
  text: string;
  mine: boolean;
}

/** Jedna linia bez nadmiarowych odstępów; pusty tekst znaczy „nic do wysłania”. */
export const cleanChat = (text: unknown) =>
  typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX) : '';

/** Linia czatu z wiadomości; nick bierzemy z listy obecnych, nie z samej wiadomości. */
export function chatLine(message: any, members: Member[], me: string): ChatLine | null {
  if (message?.t !== 'chat' || message.old) return null; // `old`: tylko dla kart sprzed numerów wersji
  const sender = members.find((m) => m.id === message.id);
  const text = cleanChat(message.text);
  return sender && text ? { nick: sender.nick, text, mine: sender.id === me } : null;
}

export const addLine = (lines: ChatLine[], line: ChatLine) => [...lines, line].slice(-CHAT_KEEP);
