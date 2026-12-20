/** Turniej w chmurze przez logowanie i wylogowanie; Supabase i przeglądarka to atrapy. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccount } from '../src/account/account';
import { loadTournament, saveTournament } from '../src/competition/storage';
import { createTournament } from '../src/competition/tournament';

const server = vi.hoisted(() => ({
  user: 'a',
  offline: false,
  saves: new Map<string, unknown>(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: server.user, email: `${server.user}@test` } } } }),
      onAuthStateChange: () => {},
      signOut: async () => {},
    },
    rpc: async () => ({ data: false, error: null }),
    from: (table: string) => ({
      select: () => ({
        eq() {
          return this;
        },
        async maybeSingle() {
          if (server.offline) return { data: null, error: { code: 'offline' } };
          const save = table === 'saves' ? server.saves.get(server.user) : undefined;
          return { data: save ? { data: save } : null, error: null };
        },
      }),
      upsert: async (row: { data: unknown }) => {
        if (!server.offline) server.saves.set(server.user, structuredClone(row.data));
        return { error: server.offline ? {} : null };
      },
      delete: () => ({
        eq() {
          return this;
        },
        then(done: (r: { error: null }) => void) {
          server.saves.delete(server.user);
          done({ error: null });
        },
      }),
    }),
  }),
}));

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});
vi.stubGlobal('location', { search: '?code=x', origin: '', pathname: '/' });

/** Otwiera grę jako zalogowany `user` i czeka na pierwsze scalenie. */
async function open(user: string) {
  server.user = user;
  const account = createAccount({ onChange: () => {}, idle: () => true });
  await new Promise((r) => setTimeout(r, 20));
  await account.sync();
  return account;
}

const tour = (seed: number) => createTournament(seed, 1, 0);

beforeEach(() => {
  store.clear();
  server.saves.clear();
  server.offline = false;
});

describe('turniej na koncie', () => {
  it('przetrwa wylogowanie i ponowne logowanie', async () => {
    saveTournament(tour(1));
    const account = await open('a');
    await account.signOut();
    expect(loadTournament()).toBeNull();
    await open('a');
    expect(server.saves.has('a')).toBe(true);
    expect(loadTournament()?.seed).toBe(1);
  });

  it('niewysłany nie przechodzi na następne konto i wraca do właściciela', async () => {
    const account = await open('a');
    server.offline = true;
    saveTournament(tour(2));
    await account.signOut();
    server.offline = false;
    await open('b');
    expect(server.saves.has('b')).toBe(false);
    expect(loadTournament()).toBeNull();
    await open('a');
    expect(loadTournament()?.seed).toBe(2);
    expect(server.saves.has('a')).toBe(true);
  });

  it('znika z przeglądarki razem z usuniętym kontem', async () => {
    saveTournament(tour(3));
    const account = await open('a');
    await account.deleteAccount();
    expect(loadTournament()).toBeNull();
  });
});
