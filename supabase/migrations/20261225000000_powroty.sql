-- Powrót: wejście po co najmniej 30 minutach przerwy, także tego samego dnia.
alter table public.events drop constraint events_type_check;
alter table public.events add constraint events_type_check check (type in ('visit', 'return', 'start', 'finish'));
