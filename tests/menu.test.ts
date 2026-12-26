import { describe, expect, it } from 'vitest';
import { PATTERNS } from '../src/account/profile';
import { menuHtml, type MenuView } from '../src/ui/menu';
import { soonPageHtml } from '../src/ui/soonPage';
import { FAULTS, stopText } from '../src/ui/verdict';

const view: MenuView = { view: 'home', tile: 0, format: 0, levels: [1, 1], muted: false, help: false };

describe('menu główne', () => {
  it('start to cztery kafelki bez ustawień biegu', () => {
    const html = menuHtml(view);
    expect(html.match(/data-tile=/g)).toHaveLength(4);
    expect(html).not.toMatch(/data-(level|track|format|command)=/);
  });

  it('format jest tylko w grze samemu, poziom i tor w obu trybach', () => {
    const solo = menuHtml({ ...view, view: 'solo' });
    const duo = menuHtml({ ...view, view: 'duo' });
    expect(solo).toContain('data-format=');
    expect(duo).not.toContain('data-format=');
    for (const html of [solo, duo]) {
      expect(html).toContain('data-level=');
      expect(html).toContain('data-track=');
      expect(html).toContain('data-command="go"');
    }
  });
});

describe('zasady', () => {
  it('przycisk jest na starcie, na komputerze i na telefonie', () => {
    for (const phone of [false, true]) {
      expect(menuHtml({ ...view, phone })).toMatch(/<button[^>]*data-help="rules"[^>]*>Zasady</);
      expect(menuHtml({ ...view, phone })).not.toContain('Kto zawinił');
      expect(menuHtml({ ...view, phone, help: 'rules' })).toContain('Kto zawinił');
    }
  });

  it('tłumaczą każdy powód wykluczenia, który sędzia pokazuje w biegu', () => {
    const html = menuHtml({ ...view, help: 'rules' }).toLowerCase();
    for (const how of Object.keys(FAULTS) as (keyof typeof FAULTS)[]) {
      const reason = stopText({ rider: 0, cause: 'foul', by: 1, how }, String).match(/\((.+)\)/)![1]!;
      expect(html).toContain(reason);
    }
  });
});

describe('menu na telefonie', () => {
  it('ma Turniej zamiast gry we dwóch', () => {
    const html = menuHtml({ ...view, phone: true });
    expect(html).toContain('Turniej');
    expect(html).not.toContain('We dwóch');
    expect(html.match(/data-tile=/g)).toHaveLength(4);
  });

  it('nie ma wyboru zawodów, a tytuł mówi, co się ustawia', () => {
    const solo = menuHtml({ ...view, view: 'solo', phone: true });
    expect(solo).not.toContain('data-format=');
    expect(solo).toContain('>Sam</h2>');
    expect(menuHtml({ ...view, view: 'solo', format: 1, phone: true })).toContain('>Turniej</h2>');
  });
});

describe('zapowiedzi Premium', () => {
  it('wyzwanie i duchy są „Wkrótce” tylko w grze samemu, a pełne zawody zostają grywalne', () => {
    const solo = menuHtml({ ...view, view: 'solo' });
    expect(solo.match(/>Wkrótce</g)).toHaveLength(2);
    expect(solo).toContain('data-format="1"');
    expect(solo).not.toContain('disabled');
    expect(menuHtml({ ...view, view: 'duo' })).not.toContain('Wkrótce');
  });

  it('pasek na starcie otwiera stronę „Wkrótce”, na komputerze i na telefonie', () => {
    for (const phone of [false, true]) expect(menuHtml({ ...view, phone })).toMatch(/<button[^>]*data-soon[^>]*>Zobacz</);
    expect(menuHtml({ ...view, view: 'solo' })).not.toContain('data-soon');
  });

  it('strona nie podaje ceny, a liczba darmowych wzorów zgadza się z profilem', () => {
    const html = soonPageHtml();
    expect(html).not.toMatch(/\d\s*zł/);
    expect(html).toContain(`Kolory i ${PATTERNS.length} wzory`);
  });
});
