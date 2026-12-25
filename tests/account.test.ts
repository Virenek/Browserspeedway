import { describe, expect, it } from 'vitest';
import { addActive, isReturn, platformOf, visit } from '../src/account/analytics';
import { applyProfile, NICK } from '../src/account/profile';
import { merge, stable } from '../src/account/sync';
import { ENTRANTS } from '../src/competition/riders';
import { menuHtml } from '../src/ui/menu';
import { RIDERS } from '../src/ui/riders';

describe('scalanie zapisu turnieju', () => {
  it('pierwsze logowanie przypisuje lokalny zapis do konta', () => expect(merge('a', null, null)).toBe('upload'));
  it('drugie urządzenie pobiera zapis z konta', () => expect(merge(null, 'a', null)).toBe('download'));
  it('bierze stronę, która się zmieniła', () => {
    expect(merge('b', 'a', 'a')).toBe('upload');
    expect(merge('a', 'b', 'a')).toBe('download');
  });
  it('przenosi usunięcie zawodów w obie strony', () => {
    expect(merge(null, 'a', 'a')).toBe('upload');
    expect(merge('a', null, 'a')).toBe('download');
  });
  it('pyta tylko, gdy obie strony się rozeszły', () => expect(merge('b', 'c', 'a')).toBe('ask'));
  it('porównuje bez względu na kolejność kluczy', () => expect(stable({ b: 1, a: [2] })).toBe(stable({ a: [2], b: 1 })));
});

describe('powroty', () => {
  it('liczy dni od pierwszej wizyty i zgłasza raz dziennie', () => {
    expect(visit(null, '2026-12-20')).toMatchObject({ days: 0, fresh: true });
    const saved = { first: '2026-12-20', last: '2026-12-27' };
    expect(visit(saved, '2026-12-27')).toMatchObject({ days: 7, fresh: false });
    expect(visit(saved, '2026-12-28')).toMatchObject({ days: 8, fresh: true });
  });
  it('powrót to wejście po co najmniej 30 minutach przerwy', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    const saved = { first: '2026-12-22', last: '2026-12-22', at: now - 30 * 60_000 };
    expect(isReturn(saved, '2026-12-22', now)).toBe(true);
    expect(isReturn({ ...saved, at: now - 29 * 60_000 }, '2026-12-22', now)).toBe(false);
    expect(isReturn(null, '2026-12-22', now)).toBe(false);
  });
  it('zapis bez godziny sprzed zmiany: powrót tylko z innego dnia', () => {
    const saved = { first: '2026-12-20', last: '2026-12-21' };
    expect(isReturn(saved, '2026-12-22', 0)).toBe(true);
    expect(isReturn(saved, '2026-12-21', 0)).toBe(false);
  });
});

describe('platforma w statystykach', () => {
  it('odróżnia komputer, Androida i sprzęt Apple z dotykiem', () => {
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10)).toBe('komputer');
    expect(platformOf('Mozilla/5.0 (Linux; Android 10; K)', 5)).toBe('android');
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe('ios');
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios');
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('komputer');
  });
});

describe('profil', () => {
  it('nick i kevlar widać w biegu i w turnieju, a po wylogowaniu wracają domyślne', () => {
    const before = structuredClone(RIDERS[0]!);
    applyProfile({ nick: 'Janek', country: 'PL', suit: { main: '#000000', accent: '#ffffff', pattern: 'halves', number: 99 } });
    expect(ENTRANTS[0]).toMatchObject({ name: 'Janek', suit: { number: 99 } });
    expect(RIDERS[0]!.name).toBe('Janek');
    applyProfile(null);
    expect(RIDERS[0]).toEqual(before);
    expect(ENTRANTS[0]!.name).toBe('Gracz');
  });
  it('nick nie przemyci HTML', () => {
    expect(NICK.test('Janek_7')).toBe(true);
    expect(NICK.test('<img>')).toBe(false);
    expect(NICK.test('ab')).toBe(false);
  });
});

describe('kafelek Profil', () => {
  const view = { view: 'home' as const, tile: 0, format: 0, levels: [1, 1], muted: false, help: false as const };
  const profileTile = (html: string) => html.match(/<button[^>]*data-tile="3"[^>]*>/)![0];
  it('jest wyłączony bez konfiguracji, a nick jest tekstem', () => {
    expect(profileTile(menuHtml(view))).toContain('disabled');
    expect(profileTile(menuHtml({ ...view, account: null }))).not.toContain('disabled');
    expect(menuHtml({ ...view, account: '<b>' })).not.toContain('<b>');
  });
});

describe('czas sesji', () => {
  it('liczy tylko czas widocznej karty, a długą przerwę przycina', () => {
    expect(addActive(5000, null, 999_000)).toBe(5000);
    expect(addActive(5000, 1000, 61_000)).toBe(65_000);
    expect(addActive(0, 0, 3_600_000)).toBe(90_000);
  });
});
