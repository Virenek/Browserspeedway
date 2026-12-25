import { expect, it } from 'vitest';
import { createBike } from '../src/sim/bike';
import type { Incident } from '../src/sim/types';
import { outcome, outText, stopText } from '../src/ui/verdict';

const name = (i: number) => ['Ty', 'Ala', 'Bo', 'Cz'][i]!;
const foul: Incident = { rider: 1, cause: 'foul', by: 0, how: 'cut' };
const bike = (more: object) => ({ ...createBike(0, 0, 0), ...more });

it('po przerwaniu mówi, kto odpada, za co i kto upadł', () => {
  expect(stopText(foul, name)).toBe('Bieg przerwany\nWykluczenie: Ty (zajechanie drogi)\nUpadek: Ala\nPowtórka z tych samych pól');
  // ktoś mógł wypaść wcześniej, więc nie obiecuje pełnej obsady
  expect(stopText({ rider: 1, cause: 'unclear', by: 0, how: null }, name)).toBe('Bieg przerwany\nKontakt bez winnego\nPowtórka bez wykluczenia');
});

it('zawodnik dowiaduje się, czemu nie jedzie, a po własnym błędzie bez rywala sędzia milczy', () => {
  expect(outText(0, bike({ excluded: true }), [foul], name)).toBe('Wykluczenie!\nZa zajechanie drogi: upadek, Ala');
  expect(outText(1, bike({ fallen: true, placed: 1 }), [foul], name)).toBe('Upadek nie z Twojej winy\nSędzia zalicza miejsce: 2.');
  expect(outText(1, bike({ fallen: true, placed: 1 }), [{ rider: 1, cause: 'unclear', by: 0, how: null }], name)).toBe('Upadek bez jasnej winy\nSędzia zalicza miejsce: 2.');
  expect(outText(0, bike({ fallen: true }), [{ rider: 0, cause: 'own', by: 2, how: 'rear' }], name)).toContain('najechanie od tyłu');
  expect(outText(0, bike({ absent: true, excluded: true }), [], name)).toContain('bez Ciebie');
  expect(outText(0, bike({ fallen: true }), [{ rider: 0, cause: 'own', by: null, how: null }], name)).toBe('');
  expect(outText(0, bike({ excluded: true }), [], name)).toBe(''); // biała linia ma swój komunikat
});

it('w wynikach zaliczone miejsce nie wygląda jak upadek', () => {
  expect(outcome(bike({ fallen: true, placed: 0 }))).toBe('miejsce zaliczone');
  expect(outcome(bike({ fallen: true }))).toBe('upadek');
  expect(outcome(bike({ finishTime: 61.5 }))).toBe('61.50 s');
});
