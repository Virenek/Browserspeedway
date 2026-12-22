/** Zdarzenia i sesje bez identyfikatora gracza, zwykłym fetch: gość nie pobiera biblioteki Supabase. */
import { ENABLED, KEY, URL_ } from './config';

export type GameMode = 'single' | 'split' | 'turniej' | 'online' | 'mecz';
const VISITS = 'zuzel.wizyty';

function post(path: string, body: object) {
  if (!ENABLED || import.meta.env.DEV) return; // próby na własnym komputerze nie liczą się
  void fetch(`${URL_}/rest/v1/${path}`, {
    method: 'POST',
    headers: { apikey: KEY!, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => {});
}

/** Który to dzień od pierwszej wizyty i czy dziś już tu byliśmy. */
export function visit(saved: { first: string; last: string } | null, today: string) {
  const first = saved?.first ?? today;
  const days = Math.min(3650, Math.max(0, Math.round((Date.parse(today) - Date.parse(first)) / 86_400_000)));
  return { days, fresh: saved?.last !== today, saved: { first, last: today } };
}

const PING_MS = 60_000;

/** Czas z widoczną kartą. Uśpiony komputer nie zgłasza ukrycia, więc długa przerwa liczy się tylko do 90 s. */
export const addActive = (total: number, since: number | null, now: number) =>
  since === null ? total : total + Math.min(90_000, Math.max(0, now - since));

let days = 0;
let starts = 0;
let finishes = 0;
let active = 0;
let since: number | null = null;
let session = '';

function ping() {
  if (!session) return;
  const now = Date.now();
  const visible = document.visibilityState === 'visible';
  active = addActive(active, since, now);
  since = visible ? now : null;
  post('rpc/ping', {
    sesja: session,
    sekundy: Math.min(86_400, Math.round(active / 1000)),
    dni: days,
    biegi: starts,
    ukonczone: finishes,
    widoczna: visible,
  });
}

/** Sygnał co minutę z widocznej karty oraz przy jej ukryciu i powrocie. */
function trackSession() {
  session = crypto.randomUUID?.() ?? ''; // tylko w pamięci; bez HTTPS funkcji nie ma
  ping();
  setInterval(() => document.visibilityState === 'visible' && ping(), PING_MS);
  document.addEventListener('visibilitychange', ping);
}

export function trackVisit() {
  try {
    const v = visit(JSON.parse(localStorage.getItem(VISITS) ?? 'null'), new Date().toISOString().slice(0, 10));
    days = v.days;
    localStorage.setItem(VISITS, JSON.stringify(v.saved));
    if (v.fresh) post('events', { type: 'visit', days });
  } catch {
    /* bez pamięci przeglądarki nie wiemy, czy ktoś wraca */
  }
  trackSession();
}

/** `humans`: ilu ludzi (bez botów) jedzie w biegu online; poza siecią nie ma czego zgłaszać. */
export function trackHeat(type: 'start' | 'finish', mode: GameMode, track: number, humans?: number) {
  if (type === 'start') starts++;
  else finishes++;
  post('events', { type, mode, track, days, humans });
  ping();
}
