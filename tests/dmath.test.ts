import { describe, expect, it } from 'vitest';
import { atan, atan2, cos, hypot, sin } from '../src/sim/dmath';

describe('dmath', () => {
  const xs = Array.from({ length: 4001 }, (_, i) => (i - 2000) * 0.01237);

  it('sin i cos zgadzają się z Math', () => {
    for (const x of [...xs, 1e3, -1e4]) {
      expect(Math.abs(sin(x) - Math.sin(x))).toBeLessThan(1e-12);
      expect(Math.abs(cos(x) - Math.cos(x))).toBeLessThan(1e-12);
    }
  });

  it('atan i atan2 zgadzają się z Math', () => {
    for (const x of [...xs, 1e8, -1e8]) expect(Math.abs(atan(x) - Math.atan(x))).toBeLessThan(1e-14);
    for (const y of [-30, -1, -1e-9, -0, 0, 1e-9, 1, 30])
      for (const x of [-30, -1, -1e-9, -0, 0, 1e-9, 1, 30]) expect(Math.abs(atan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-14);
  });

  it('hypot', () => {
    expect(hypot(3, 4)).toBe(5);
    expect(hypot(-22, 0)).toBe(22);
  });
});

/** IEEE 754 gwarantuje identyczny wynik tylko dla części działań; reszta różni się między przeglądarkami. */
describe('strażnik determinizmu w src/sim', () => {
  const EXACT = ['sqrt', 'abs', 'min', 'max', 'floor', 'round', 'sign', 'imul', 'PI'];
  const files = Object.entries(import.meta.glob('../src/sim/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>);

  it.each(files)('%s', (_file, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    const forbidden = [...code.matchAll(/\bMath\b(?:\.(\w+))?/g)].filter((m) => !EXACT.includes(m[1]!)).map((m) => m[0]);
    expect(forbidden).toEqual([]);
    expect(code).not.toMatch(/\*\*/);
  });
});
