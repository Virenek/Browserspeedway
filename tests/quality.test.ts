import { describe, expect, it } from 'vitest';
import { createGovernor, degrade, guessLevel, PROFILES, type Profile } from '../src/render/quality';

/** Ile razy w ciągu `seconds` klatek o długości `dt` regulator każe zejść niżej. */
const steps = (dt: number, seconds: number) => {
  const governor = createGovernor();
  let count = 0;
  for (let t = 0; t < seconds; t += dt) if (governor.frame(dt)) count++;
  return count;
};

describe('jakość grafiki', () => {
  it('zgaduje poziom ze sprzętu', () => {
    expect(guessLevel({ touch: true, cores: 8, memory: 8 })).toBe('low');
    expect(guessLevel({ touch: false, cores: 4, memory: 8 })).toBe('medium');
    expect(guessLevel({ touch: false, cores: 16 })).toBe('high');
  });

  it('płynnej gry nie rusza, wlokącą się odciąża', () => {
    expect(steps(1 / 60, 30)).toBe(0);
    expect(steps(1 / 30, 7)).toBe(2);
  });

  it('nie liczy długich przerw po przełączeniu karty', () => {
    expect(steps(1, 30)).toBe(0);
  });

  it('odciąża krok po kroku aż do końca', () => {
    let profile: Profile = PROFILES.high;
    const seen = [profile.level];
    for (let i = 0; i < 20; i++) {
      const next = degrade(profile);
      if (!next) break;
      profile = next;
      seen.push(profile.level);
    }
    expect([...new Set(seen)]).toEqual(['high', 'medium', 'low']);
    expect(degrade(profile)).toBeNull();
  });
});
