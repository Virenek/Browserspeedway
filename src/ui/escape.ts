/** Tekst od gracza (nick, e-mail) przed wstawieniem do HTML. */
export const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
