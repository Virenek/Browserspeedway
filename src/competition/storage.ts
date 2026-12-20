import type { Tournament } from './tournament';

const KEY = 'zuzel.turniej';
let changed = () => {};

/** Konto dowiaduje się, że zapis w przeglądarce się zmienił. */
export function onTournamentChange(listener: () => void) {
  changed = listener;
}

export function loadTournament(): Tournament | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Tournament | null;
    return saved?.version === 1 ? saved : null;
  } catch {
    return null;
  }
}

/** Zapis bez zgłaszania zmiany: tak wgrywa go konto. */
export function storeTournament(t: Tournament | null) {
  try {
    if (t) localStorage.setItem(KEY, JSON.stringify(t));
    else localStorage.removeItem(KEY);
  } catch {
    /* tryb prywatny albo pełna pamięć */
  }
}

/** Bez dostępu do pamięci przeglądarki turniej trwa tylko do zamknięcia karty. */
export function saveTournament(t: Tournament) {
  storeTournament(t);
  changed();
}

export function clearTournament() {
  storeTournament(null);
  changed();
}
