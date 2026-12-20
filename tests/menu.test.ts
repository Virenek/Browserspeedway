import { describe, expect, it } from 'vitest';
import { canStart, menuHtml } from '../src/ui/menu';

describe('menu główne', () => {
  it('wystartować można jeden bieg w single playerze i split screenie', () => {
    expect(canStart({ mode: 0, format: 0 })).toBe(true);
    expect(canStart({ mode: 1, format: 0 })).toBe(true);
    expect(canStart({ mode: 0, format: 1 })).toBe(false);
    for (const mode of [2, 3]) expect(canStart({ mode, format: 0 })).toBe(false);
  });

  it('poziom trudności pojawia się tylko na wybranym polu z botami', () => {
    const groups = (mode: number) => {
      const html = menuHtml({ mode, format: 0, levels: [1, 1], muted: false, help: false });
      return html.split('class="levels"').length - 1;
    };
    expect([0, 1, 2, 3].map(groups)).toEqual([1, 1, 0, 0]);
  });
});
