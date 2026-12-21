-- Polityka prywatności: statystyki trzymamy 12 miesięcy. Sprzątanie przy dopisywaniu, bez crona.
create index events_at_idx on public.events (at);

create function public.purge_events() returns trigger
language plpgsql security definer set search_path = ''
as $$ begin
  delete from public.events where at < now() - interval '12 months';
  return null;
end $$;

revoke execute on function public.purge_events() from public, anon, authenticated;

create trigger events_purge after insert on public.events
  for each statement execute function public.purge_events();
