import { describe, expect, it } from 'vitest';
import { addActive, visit } from '../src/account/analytics';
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
  const view = { view: 'home' as const, tile: 0, format: 0, levels: [1, 1], muted: false, help: false };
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
