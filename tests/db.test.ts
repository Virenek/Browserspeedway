/** Uprawnienia bazy na Postgresie w WASM; `auth` i role to atrapy tego, co daje Supabase. */
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const db = new PGlite();

/** Zapytanie jako dany użytkownik; bez `who` jako gość. */
async function as(who: string | null, sql: string) {
  await db.exec(`set test.uid = '${who ?? ''}'; set role ${who ? 'authenticated' : 'anon'}`);
  try {
    return await db.query<Record<string, unknown>>(sql);
  } finally {
    await db.exec('reset role');
  }
}

const profile = (id: string, nick: string) =>
  `insert into profiles values ('${id}', '${nick}', 'PL', '#000000', '#ffffff', 'halves', 7)`;

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
  `);
  const files = import.meta.glob<string>('../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true });
  for (const path of Object.keys(files).sort()) await db.exec(files[path]!);
  await db.exec(`insert into auth.users values ('${A}'), ('${B}')`);
  await as(A, profile(A, 'Janek'));
  await db.exec(`insert into entitlements values ('${A}', now() + interval '1 day', 'test')`);
  await as(A, `insert into saves values ('${A}', 'turniej', '{}')`);
}, 60_000);

describe('profile', () => {
  it('nie pozwalają zmienić ani podszyć się pod cudzy', async () => {
    expect((await as(B, `update profiles set nick = 'Zly' where id = '${A}'`)).affectedRows).toBe(0);
    await expect(as(B, profile(A, 'Inny'))).rejects.toThrow(/row-level security/);
  });
  it('mają nick unikalny bez względu na wielkość liter', async () => {
    await expect(as(B, profile(B, 'JANEK'))).rejects.toThrow(/profiles_nick_key/);
  });
  it('odrzucają zły nick', async () => {
    await expect(as(B, profile(B, '<b>x</b>'))).rejects.toThrow(/check/);
  });
  it('są niewidoczne dla gościa', async () => {
    await expect(as(null, 'select * from profiles')).rejects.toThrow(/permission denied/);
  });
});

describe('Premium', () => {
  it('nie da się go sobie nadać ani przedłużyć', async () => {
    await expect(as(B, `insert into entitlements values ('${B}', now() + interval '1 year', 'x')`)).rejects.toThrow(/permission denied/);
    await expect(as(A, `update entitlements set premium_until = 'infinity'`)).rejects.toThrow(/permission denied/);
  });
  it('has_premium mówi prawdę tylko właścicielowi', async () => {
    const ask = async (who: string, about = '') => (await as(who, `select has_premium(${about}) as p`)).rows[0]!.p;
    expect(await ask(A)).toBe(true);
    expect(await ask(B)).toBe(false);
    expect(await ask(B, `'${A}'`)).toBe(false);
  });
});

describe('zapisy i analityka', () => {
  it('cudzego zapisu nie widać i nie da się usunąć', async () => {
    expect((await as(B, 'select * from saves')).rows).toHaveLength(0);
    expect((await as(B, 'delete from saves')).affectedRows).toBe(0);
  });
  it('zdarzenie może dopisać każdy, ale nikt z klienta go nie przeczyta', async () => {
    await as(null, `insert into events (type, days) values ('visit', 0)`);
    await expect(as(A, 'select * from events')).rejects.toThrow(/permission denied/);
    await expect(as(null, `insert into events (at, type, days) values (now(), 'visit', 0)`)).rejects.toThrow(/permission denied/);
  });
});

describe('przechowywanie statystyk', () => {
  it('starsze niż 12 miesięcy znikają przy kolejnym zdarzeniu od gracza', async () => {
    await db.exec(`insert into events (at, type, days) values (now() - interval '11 months', 'start', 1)`);
    await db.exec(`insert into events (at, type, days) values (now() - interval '13 months', 'finish', 2)`);
    await as(null, `insert into events (type, days) values ('visit', 3)`);
    const left = await db.query<{ days: number }>('select days from events where days > 0 order by days');
    expect(left.rows.map((r) => r.days)).toEqual([1, 3]);
  });
});

describe('sesje', () => {
  const ping = (seconds: number, starts: number, visible = true) =>
    as(null, `select ping('${B}', ${seconds}, 0, ${starts}, 0, ${visible})`);
  it('gość tylko zgłasza sygnał, a liczniki nie maleją', async () => {
    await ping(60, 2);
    await ping(10, 1, false);
    const rows = (await db.query('select seconds, starts, visible from sessions')).rows;
    expect(rows).toEqual([{ seconds: 60, starts: 2, visible: false }]);
    await expect(as(null, 'select * from sessions')).rejects.toThrow(/permission denied/);
    await expect(as(A, 'delete from sessions')).rejects.toThrow(/permission denied/);
    await expect(ping(100_000, 1)).rejects.toThrow(/check/);
  });
  it('przyjmują wyścig online w zdarzeniach', async () => {
    await as(null, `insert into events (type, mode, track, days) values ('start', 'online', 0, 0)`);
    await as(null, `insert into events (type, days) values ('return', 0)`);
    await as(null, `insert into events (type, mode, track, days, humans) values ('start', 'mecz', 0, 0, 2)`);
    await expect(as(null, `insert into events (type, mode, days, humans) values ('start', 'mecz', 0, 5)`)).rejects.toThrow(/check constraint/);
  });
  it('zapytania raportu działają na tym schemacie', async () => {
    const sql = import.meta.glob<string>('../supabase/analityka.sql', { query: '?raw', import: 'default', eager: true });
    await db.exec(Object.values(sql)[0]!);
  });
});

describe('usunięcie konta', () => {
  it('kasuje tylko własne konto razem z danymi', async () => {
    await expect(as(null, 'select delete_account()')).rejects.toThrow(/permission denied/);
    await as(A, 'select delete_account()');
    const left = await db.query('select (select count(*) from auth.users)::int as users, (select count(*) from profiles)::int as profiles, (select count(*) from saves)::int as saves');
    expect(left.rows[0]).toEqual({ users: 1, profiles: 0, saves: 0 });
  });
});
