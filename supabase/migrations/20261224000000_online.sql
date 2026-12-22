-- Gra online: mecz 2 na 2 osobno od wyścigu i liczba ludzi w biegu (bez botów).
alter table public.events drop constraint events_mode_check;
alter table public.events add constraint events_mode_check check (mode in ('single', 'split', 'turniej', 'online', 'mecz'));
alter table public.events add column humans smallint check (humans between 1 and 4);
grant insert (humans) on public.events to anon, authenticated;
