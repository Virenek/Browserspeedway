-- Etap 1: profile, Premium, zapis w chmurze, analityka.
-- Klient ma tylko to, co nadano niżej jawnie; o tym, które wiersze, decyduje RLS.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nick text not null check (nick ~ '^[A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż_.-][A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż _.-]{1,14}[A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż_.-]$'),
  country text check (country ~ '^[A-Z]{2}$'),
  suit_main text not null check (suit_main ~ '^#[0-9a-f]{6}$'),
  suit_accent text not null check (suit_accent ~ '^#[0-9a-f]{6}$'),
  suit_pattern text not null check (suit_pattern in ('sleeves', 'halves', 'chevron', 'stripes')),
  suit_number smallint not null check (suit_number between 1 and 99)
);
create unique index profiles_nick_key on public.profiles (lower(nick));

create table public.entitlements (
  user_id uuid primary key references auth.users (id) on delete cascade,
  premium_until timestamptz not null,
  source text not null
);

create table public.saves (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind = 'turniej'),
  data jsonb not null check (pg_column_size(data) < 100000),
  primary key (user_id, kind)
);

-- bez identyfikatora gracza: tylko co się stało i po ilu dniach od pierwszej wizyty
create table public.events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  type text not null check (type in ('visit', 'start', 'finish')),
  mode text check (mode in ('single', 'split', 'turniej')),
  track smallint check (track between 0 and 99),
  days smallint not null check (days between 0 and 3650)
);

alter table public.profiles enable row level security;
alter table public.entitlements enable row level security;
alter table public.saves enable row level security;
alter table public.events enable row level security;

revoke all on public.profiles, public.entitlements, public.saves, public.events from anon, authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select on public.entitlements to authenticated;
grant select, insert, update, delete on public.saves to authenticated;
grant insert (type, mode, track, days) on public.events to anon, authenticated;
grant all on public.profiles, public.entitlements, public.saves, public.events to service_role;

-- nicki będą widoczne w rankingu, więc profile czyta każdy zalogowany
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_add on public.profiles for insert to authenticated with check (id = auth.uid());
create policy profiles_change on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy entitlements_read on public.entitlements for select to authenticated using (user_id = auth.uid());
create policy saves_own on public.saves for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy events_add on public.events for insert to anon, authenticated with check (true);

-- security invoker: o cudzym Premium klient dostanie zawsze „nie”, bo RLS nie pokaże mu wiersza
create function public.has_premium(who uuid default auth.uid()) returns boolean
language sql stable set search_path = ''
as $$ select exists (select 1 from public.entitlements e where e.user_id = who and e.premium_until > now()) $$;

create function public.delete_account() returns void
language sql security definer set search_path = ''
as $$ delete from auth.users where id = auth.uid() $$;

revoke execute on function public.has_premium(uuid), public.delete_account() from public, anon;
grant execute on function public.has_premium(uuid) to authenticated, service_role;
grant execute on function public.delete_account() to authenticated;
