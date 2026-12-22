-- Sesje gry: kto gra teraz i jak długo. Numer sesji jest losowy, nie przeżywa zamknięcia karty.
alter table public.events drop constraint events_mode_check;
alter table public.events add constraint events_mode_check check (mode in ('single', 'split', 'turniej', 'online'));

create table public.sessions (
  id uuid primary key,
  started_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  visible boolean not null,
  seconds int not null check (seconds between 0 and 86400), -- czas z widoczną kartą
  days smallint not null check (days between 0 and 3650),
  starts int not null check (starts between 0 and 10000),
  finishes int not null check (finishes between 0 and 10000)
);
create index sessions_last_seen_idx on public.sessions (last_seen);

alter table public.sessions enable row level security;
revoke all on public.sessions from anon, authenticated;
grant all on public.sessions to service_role;

-- Gra nie dostaje praw do tabeli: może tylko zgłosić sygnał swojej sesji. Liczniki nie maleją.
create function public.ping(sesja uuid, sekundy int, dni int, biegi int, ukonczone int, widoczna boolean) returns void
language sql security definer set search_path = ''
as $$
  insert into public.sessions as s (id, visible, seconds, days, starts, finishes)
  values (sesja, widoczna, sekundy, dni, biegi, ukonczone)
  on conflict (id) do update set
    last_seen = now(),
    visible = excluded.visible,
    seconds = greatest(s.seconds, excluded.seconds),
    starts = greatest(s.starts, excluded.starts),
    finishes = greatest(s.finishes, excluded.finishes)
$$;
revoke execute on function public.ping(uuid, int, int, int, int, boolean) from public;
grant execute on function public.ping(uuid, int, int, int, int, boolean) to anon, authenticated;

-- jak przy zdarzeniach: 12 miesięcy, sprzątanie przy dopisywaniu
create function public.purge_sessions() returns trigger
language plpgsql security definer set search_path = ''
as $$ begin
  delete from public.sessions where last_seen < now() - interval '12 months';
  return null;
end $$;
revoke execute on function public.purge_sessions() from public, anon, authenticated;
create trigger sessions_purge after insert on public.sessions
  for each statement execute function public.purge_sessions();
