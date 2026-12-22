/** Konto: logowanie przez Google, profil, Premium i turniej w chmurze. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadTournament, onTournamentChange, storeTournament } from '../competition/storage';
import type { Tournament } from '../competition/tournament';
import { ENABLED, KEY, URL_ } from './config';
import { applyProfile, type Profile } from './profile';
import { merge, stable } from './sync';

/** `zuzel.chmura`: co ostatnio było zgodne na koncie i w przeglądarce. */
const BASE = 'zuzel.chmura';

export interface Account {
  email: string;
  profile: Profile | null;
  /** koniec Premium, jeśli trwa */
  premiumUntil: string | null;
  /** profilu nie dało się wczytać, więc nie wolno go nadpisać */
  unread?: boolean;
}

interface Hooks {
  /** zmienił się użytkownik albo profil */
  onChange(account: Account | null): void;
  /** czy można teraz podmienić zapis turnieju (nie w trakcie zawodów) */
  idle(): boolean;
}

let loading: Promise<SupabaseClient> | null = null;
/** Biblioteka pobiera się dopiero, gdy ktoś się loguje albo już był zalogowany. */
export const client = () =>
  (loading ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(URL_!, KEY!, { auth: { flowType: 'pkce' }, realtime: { params: { eventsPerSecond: 40 }, worker: true } }),
  ));

function mayBeSignedIn() {
  try {
    const ref = new URL(URL_!).hostname.split('.')[0];
    return localStorage.getItem(`sb-${ref}-auth-token`) !== null || new URLSearchParams(location.search).has('code');
  } catch {
    return false;
  }
}

interface Base {
  /** czyj jest turniej w przeglądarce; brak wpisu = gościa */
  user: string;
  data: string | null;
}

function readBase(): Base | null {
  try {
    return JSON.parse(localStorage.getItem(BASE) ?? 'null') as Base | null;
  } catch {
    return null;
  }
}

function writeBase(user: string, data: string | null) {
  try {
    localStorage.setItem(BASE, JSON.stringify({ user, data }));
  } catch {
    /* bez pamięci przeglądarki nie ma też czego scalać */
  }
}

function forgetLocal() {
  storeTournament(null);
  try {
    localStorage.removeItem(BASE);
  } catch {
    /* jak wyżej */
  }
}

/**
 * Turniej gościa przypisuje się do logującego. Niewysłany turniej innego konta czeka z boku
 * na właściciela, zamiast trafić na cudze konto.
 */
function claim(user: string) {
  const owner = readBase()?.user;
  if (owner === user) return;
  try {
    const KEPT = 'zuzel.turniej.';
    if (owner) {
      const local = loadTournament();
      if (local) localStorage.setItem(KEPT + owner, JSON.stringify(local));
      storeTournament(null);
    }
    const kept = localStorage.getItem(KEPT + user);
    if (kept && !loadTournament()) storeTournament(JSON.parse(kept) as Tournament);
    localStorage.removeItem(KEPT + user);
  } catch {
    /* jak wyżej */
  }
  writeBase(user, null);
}

export function createAccount(hooks: Hooks) {
  let user: { id: string; email: string } | null = null;
  let account: Account | null = null;
  let queue = Promise.resolve();
  let declined = false; // gracz nie chciał teraz rozstrzygać; zapytamy po odświeżeniu

  const forget = () => {
    user = account = null;
    publish();
  };

  const publish = () => {
    applyProfile(account?.profile ?? null);
    hooks.onChange(account);
  };

  async function load() {
    const db = await client();
    const { data } = await db.auth.getSession();
    const u = data.session?.user;
    if (!u) return;
    user = { id: u.id, email: u.email ?? '' };
    claim(u.id);
    // wylogowanie w innej karcie albo wygasła sesja
    db.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && user) forget();
    });
    account = { email: user.email, profile: null, premiumUntil: null };
    publish();

    const [profile, premium, entitlement] = await Promise.all([
      db.from('profiles').select('*').eq('id', u.id).maybeSingle(),
      db.rpc('has_premium'),
      db.from('entitlements').select('premium_until').maybeSingle(),
    ]);
    const row = profile.data;
    account = {
      email: user.email,
      unread: Boolean(profile.error),
      profile: row && {
        nick: row.nick,
        country: row.country,
        suit: { main: row.suit_main, accent: row.suit_accent, pattern: row.suit_pattern, number: row.suit_number },
      },
      // o tym, czy Premium trwa, decyduje baza; data jest tylko do pokazania
      premiumUntil: premium.data === true ? (entitlement.data?.premium_until ?? null) : null,
    };
    publish();
    await sync();
  }

  async function syncNow() {
    if (!user) return;
    const db = await client();
    const id = user.id;
    const { data: row, error } = await db.from('saves').select('data').eq('kind', 'turniej').maybeSingle();
    if (error) return; // brak sieci: spróbujemy przy następnym zapisie
    const local = loadTournament();
    const here = local && stable(local);
    const remote = row?.data as Tournament | undefined;
    const there = remote?.version === 1 ? stable(remote) : null;

    const base = readBase();
    let action = merge(here, there, base?.user === id ? base.data : null);
    if (action === 'same') return writeBase(id, here);
    if (action === 'ask') {
      if (!hooks.idle() || declined) return;
      // zamknięcie okienka (Esc) niczego nie nadpisuje
      if (confirm('Na koncie jest inny zapis zawodów.\n\nWczytać go i zastąpić ten z tej przeglądarki?')) action = 'download';
      else if (confirm('Zastąpić zapis na koncie tym z tej przeglądarki?')) action = 'upload';
      else {
        declined = true;
        return;
      }
    }
    if (action === 'download') {
      if (!hooks.idle()) return;
      storeTournament(remote ?? null);
      return writeBase(id, there);
    }
    const sent = local
      ? await db.from('saves').upsert({ user_id: id, kind: 'turniej', data: local })
      : await db.from('saves').delete().eq('user_id', id).eq('kind', 'turniej');
    if (!sent.error) writeBase(id, here);
  }

  /** Po kolei, żeby starszy zapis nie dogonił nowszego. */
  const sync = () => (queue = queue.then(syncNow).catch(() => {}));

  if (ENABLED) {
    onTournamentChange(() => void sync());
    if (mayBeSignedIn()) void load().catch(() => {});
  }

  return {
    sync,

    async signIn() {
      const db = await client();
      await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
    },

    /** Zapis, który jest już na koncie, znika z przeglądarki; inaczej przeszedłby na następne konto. */
    async signOut() {
      await sync();
      const local = loadTournament();
      if (user && (local && stable(local)) === readBase()?.data) forgetLocal();
      await (await client()).auth.signOut({ scope: 'local' });
      forget();
    },

    /** Zwraca opis błędu albo null. */
    async saveProfile(p: Profile): Promise<string | null> {
      if (!user) return 'Nie jesteś zalogowany.';
      if (account?.unread) return 'Nie udało się wczytać profilu. Odśwież stronę.';
      const { error } = await (await client()).from('profiles').upsert({
        id: user.id,
        nick: p.nick,
        country: p.country,
        suit_main: p.suit.main,
        suit_accent: p.suit.accent,
        suit_pattern: p.suit.pattern,
        suit_number: p.suit.number,
      });
      if (error) return error.code === '23505' ? 'Ten nick jest zajęty.' : 'Nie udało się zapisać. Spróbuj ponownie.';
      account = { ...account!, profile: p };
      publish();
      return null;
    },

    async deleteAccount(): Promise<string | null> {
      const db = await client();
      const { error } = await db.rpc('delete_account');
      if (error) return 'Nie udało się usunąć konta. Spróbuj ponownie.';
      forgetLocal();
      await db.auth.signOut({ scope: 'local' });
      forget();
      return null;
    },
  };
}
