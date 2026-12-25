/**
 * Poziomy jakości grafiki. Zmieniają tylko wygląd: fizyka i rywale są na każdym te same.
 * „Auto” zgaduje poziom ze sprzętu, a gdy klatki się wloką, schodzi niżej.
 */

export type Level = 'low' | 'medium' | 'high';
export type Choice = 'auto' | Level;
export const CHOICES: Choice[] = ['auto', 'low', 'medium', 'high'];

export interface Profile {
  level: Level;
  /** górna granica gęstości pikseli */
  pixelRatio: number;
  /** bok mapy cieni; 0 = bez mapy cieni, motocykle rzucają uproszczony cień z groundShadow.ts */
  shadows: number;
  /** ile grudek i kłębów pyłu może wisieć naraz */
  clods: number;
  puffs: number;
  /** lżejszy model kibica */
  lightCrowd: boolean;
  /** ile pierwszych rzędów trybun to modele kibiców; dalsze to obrazki */
  fanRows: number;
  /** ułamek publiczności */
  crowd: number;
  trees: number;
  /** ułamek rozdzielczości malowania motocykla i napisów na stroju */
  paintScale: number;
  /** dłuższy bok obrazka z nieruchomym cieniem stadionu, px */
  shadeWidth: number;
}

export const PROFILES: Record<Level, Profile> = {
  low: { level: 'low', pixelRatio: 1, shadows: 0, clods: 350, puffs: 90, lightCrowd: true, fanRows: 1, crowd: 0.85, trees: 420, paintScale: 0.5, shadeWidth: 1024 },
  medium: { level: 'medium', pixelRatio: 1.25, shadows: 1024, clods: 800, puffs: 220, lightCrowd: true, fanRows: 2, crowd: 1, trees: 750, paintScale: 1, shadeWidth: 2048 },
  high: { level: 'high', pixelRatio: 2, shadows: 2048, clods: 1600, puffs: 420, lightCrowd: false, fanRows: 2, crowd: 1, trees: 1000, paintScale: 1, shadeWidth: 2048 },
};

export interface Device {
  /** ekran dotykowy, czyli telefon albo tablet */
  touch: boolean;
  cores: number;
  /** GB; przeglądarki poza Chrome tego nie podają */
  memory?: number;
}

export function guessLevel({ touch, cores, memory = 8 }: Device): Level {
  if (touch || cores <= 2 || memory <= 2) return 'low';
  if (cores <= 4 || memory <= 4) return 'medium';
  return 'high';
}

const WINDOW = 3; // s pomiaru przed decyzją
const SLOW = 1 / 48; // średnia klatka dłuższa niż ta: za ciężko

/**
 * Pilnuje płynności w trybie auto. Dostaje czasy klatek i mówi, o ile stopni jest już za ciężko.
 * Stopnie idą tylko w dół, żeby obraz nie skakał w tę i z powrotem.
 */
export function createGovernor() {
  let time = 0;
  let frames = 0;
  return {
    /** true: trzeba zejść o stopień niżej */
    frame(dt: number): boolean {
      // długa przerwa to przełączona karta albo doczytywanie, nie słaby sprzęt
      if (dt <= 0 || dt > 0.25) return false;
      time += dt;
      frames++;
      if (time < WINDOW) return false;
      const slow = time / frames > SLOW;
      time = 0;
      frames = 0;
      return slow;
    },
    reset() {
      time = 0;
      frames = 0;
    },
  };
}

/** Kolejne stopnie odciążania: najpierw sama rozdzielczość, bo nie trzeba nic przebudowywać. */
export function degrade(profile: Profile): Profile | null {
  if (profile.pixelRatio > 1) return { ...profile, pixelRatio: 1 };
  if (profile.level === 'high') return { ...PROFILES.medium, pixelRatio: 1 };
  if (profile.level === 'medium') return PROFILES.low;
  if (profile.pixelRatio > 0.7) return { ...profile, pixelRatio: profile.pixelRatio - 0.15 };
  return null;
}

const KEY = 'zuzel.quality';

export function loadChoice(): Choice {
  try {
    const saved = localStorage.getItem(KEY) as Choice | null;
    return saved && CHOICES.includes(saved) ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveChoice(choice: Choice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // tryb prywatny bez zapisu: wybór trwa do zamknięcia karty
  }
}

export function profileFor(choice: Choice): Profile {
  if (choice !== 'auto') return PROFILES[choice];
  const nav = navigator as Navigator & { deviceMemory?: number };
  return PROFILES[
    guessLevel({ touch: matchMedia('(pointer: coarse)').matches, cores: nav.hardwareConcurrency ?? 8, memory: nav.deviceMemory })
  ];
}
