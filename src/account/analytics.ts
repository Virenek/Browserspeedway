/** Zdarzenia i sesje bez identyfikatora gracza, zwykłym fetch: gość nie pobiera biblioteki Supabase. */
import { ENABLED, KEY, URL_ } from './config';

export type GameMode = 'single' | 'split' | 'turniej' | 'online' | 'mecz';
const VISITS = 'zuzel.wizyty';

/** Tylko rodzaj sprzętu. iPad przedstawia się jako Mac, więc poznajemy go po dotyku. */
export const platformOf = (agent: string, touchPoints: number): 'komputer' | 'android' | 'ios' =>
  /Android/.test(agent)
    ? 'android'
    : /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)
      ? 'ios'
      : 'komputer';
const platform = () => platformOf(navigator.userAgent, navigator.maxTouchPoints);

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
const BREAK_MS = 30 * 60_000;

type Saved = { first: string; last: string; at?: number };

/** Powrót to wejście po co najmniej 30 minutach od ostatniej aktywności. */
export const isReturn = (saved: Saved | null, today: string, now: number) =>
  saved !== null && (saved.at === undefined ? saved.last !== today : now - saved.at >= BREAK_MS);

/** Zapisuje godzinę ostatniej aktywności; po przerwie (i przy otwarciu gry) zgłasza wizytę i powrót. */
function arrive(opening: boolean) {
  try {
    const saved: Saved | null = JSON.parse(localStorage.getItem(VISITS) ?? 'null');
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const back = isReturn(saved, today, now);
    const v = visit(saved, today);
    const count = opening || back;
    if (count) days = v.days;
    localStorage.setItem(VISITS, JSON.stringify({ ...(count ? v.saved : saved), at: now }));
    if (count && v.fresh) post('events', { type: 'visit', days, platform: platform() });
    if (back) post('events', { type: 'return', days, platform: platform() });
  } catch {
    /* bez pamięci przeglądarki nie wiemy, czy ktoś wraca */
  }
}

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
  arrive(false); // także karta, do której ktoś wrócił po przerwie
  active = addActive(active, since, now);
  since = visible ? now : null;
  post('rpc/ping', {
    sesja: session,
    sekundy: Math.min(86_400, Math.round(active / 1000)),
    dni: days,
    biegi: starts,
    ukonczone: finishes,
    widoczna: visible,
    platforma: platform(),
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
  arrive(true);
  trackSession();
}

/** `humans`: ilu ludzi (bez botów) jedzie w biegu online; poza siecią nie ma czego zgłaszać. */
export function trackHeat(type: 'start' | 'finish', mode: GameMode, track: number, humans?: number) {
  if (type === 'start') starts++;
  else finishes++;
  post('events', { type, mode, track, days, humans, platform: platform() });
  ping();
}
