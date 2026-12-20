import type { Tournament } from './tournament';

const KEY = 'zuzel.turniej';

export function loadTournament(): Tournament | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Tournament | null;
    return saved?.version === 1 ? saved : null;
  } catch {
    return null;
  }
}

/** Bez dostępu do pamięci przeglądarki turniej trwa tylko do zamknięcia karty. */
export function saveTournament(t: Tournament) {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    /* tryb prywatny albo pełna pamięć */
  }
}

export function clearTournament() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* jak wyżej */
  }
}
