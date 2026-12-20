/** Zdarzenia bez identyfikatora gracza, zwykłym fetch: gość nie pobiera biblioteki Supabase. */
import { ENABLED, KEY, URL_ } from './config';

export type GameMode = 'single' | 'split' | 'turniej';
const VISITS = 'zuzel.wizyty';

function send(row: { type: 'visit' | 'start' | 'finish'; days: number; mode?: GameMode; track?: number }) {
  if (!ENABLED || import.meta.env.DEV) return; // próby na własnym komputerze nie liczą się
  void fetch(`${URL_}/rest/v1/events`, {
    method: 'POST',
    headers: { apikey: KEY!, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(row),
    keepalive: true,
  }).catch(() => {});
}

/** Który to dzień od pierwszej wizyty i czy dziś już tu byliśmy. */
export function visit(saved: { first: string; last: string } | null, today: string) {
  const first = saved?.first ?? today;
  const days = Math.min(3650, Math.max(0, Math.round((Date.parse(today) - Date.parse(first)) / 86_400_000)));
  return { days, fresh: saved?.last !== today, saved: { first, last: today } };
}

let days = 0;

export function trackVisit() {
  try {
    const v = visit(JSON.parse(localStorage.getItem(VISITS) ?? 'null'), new Date().toISOString().slice(0, 10));
    days = v.days;
    localStorage.setItem(VISITS, JSON.stringify(v.saved));
    if (v.fresh) send({ type: 'visit', days });
  } catch {
    /* bez pamięci przeglądarki nie wiemy, czy ktoś wraca */
  }
}

export const trackHeat = (type: 'start' | 'finish', mode: GameMode, track: number) => send({ type, mode, track, days });
