import { expect, it } from 'vitest';
import { check, type Golden } from './golden';
import golden from './golden.json';

it('wzorcowe przejazdy dają ten sam wynik (inaczej: podbij SIM_VERSION i npm run golden)', { timeout: 120000 }, () => {
  expect(check(golden as Golden)).toEqual([]);
});
