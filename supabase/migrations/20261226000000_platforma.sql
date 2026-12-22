-- Platforma w statystykach: komputer, Android albo iPhone/iPad. Bez modelu telefonu i wersji systemu.
alter table public.events add column platform text check (platform in ('komputer', 'android', 'ios'));
grant insert (platform) on public.events to anon, authenticated;
alter table public.sessions add column platform text check (platform in ('komputer', 'android', 'ios'));

-- Nowy argument ma wartość domyślną, więc karty ze starszą wersją gry dalej zgłaszają sygnał.
drop function public.ping(uuid, int, int, int, int, boolean);
create function public.ping(sesja uuid, sekundy int, dni int, biegi int, ukonczone int, widoczna boolean, platforma text default null) returns void
language sql security definer set search_path = ''
as $$
  insert into public.sessions as s (id, visible, seconds, days, starts, finishes, platform)
  values (sesja, widoczna, sekundy, dni, biegi, ukonczone, platforma)
  on conflict (id) do update set
    last_seen = now(),
    visible = excluded.visible,
    seconds = greatest(s.seconds, excluded.seconds),
    starts = greatest(s.starts, excluded.starts),
    finishes = greatest(s.finishes, excluded.finishes)
$$;
revoke execute on function public.ping(uuid, int, int, int, int, boolean, text) from public;
grant execute on function public.ping(uuid, int, int, int, int, boolean, text) to anon, authenticated;
