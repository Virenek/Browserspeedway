-- Każde zapytanie to osobny snippet w SQL Editor i osobny blok raportu w Supabase. Czas polski.

-- Teraz: otwarte i widoczne karty z sygnałem z ostatnich 2 minut
select count(*) as gra_teraz,
  count(*) filter (where starts > 0) as w_tym_jechali
from public.sessions where visible and last_seen > now() - interval '2 minutes';

-- Sesje dziennie: kto zagrał, kto nie ukończył żadnego biegu, jak długo grał
select (started_at at time zone 'Europe/Warsaw')::date as dzien,
  count(*) as sesje,
  count(*) filter (where starts > 0) as z_biegiem,
  count(*) filter (where starts > 0 and finishes = 0) as bez_ukonczonego,
  round((percentile_cont(0.5) within group (order by seconds) / 60)::numeric, 1) as mediana_minut,
  round(avg(seconds) / 60.0, 1) as srednia_minut,
  sum(seconds) / 3600 as godziny_razem
from public.sessions group by 1 order by 1 desc;

-- Ruch godzinowy z ostatnich 3 dni
select date_trunc('hour', started_at at time zone 'Europe/Warsaw') as godzina,
  count(*) as sesje, count(*) filter (where starts > 0) as z_biegiem
from public.sessions where started_at > now() - interval '3 days' group by 1 order by 1;

-- Powroty. 'visit' idzie raz dziennie z przeglądarki, więc liczy przeglądarki, a nie wejścia.
select (at at time zone 'Europe/Warsaw')::date as dzien,
  count(*) filter (where type = 'visit' and days = 0) as nowi,
  count(*) filter (where type = 'visit' and days > 0) as wracajacy,
  count(*) filter (where type = 'visit' and days >= 7) as po_tygodniu,
  count(*) filter (where type = 'return') as powroty,
  count(*) filter (where type = 'start') as biegi,
  count(*) filter (where type = 'finish') as ukonczone
from public.events group by 1 order by 1 desc;

-- Tryby i tory
select mode, track, count(*) filter (where type = 'start') as start, count(*) filter (where type = 'finish') as meta
from public.events where type in ('start', 'finish') group by 1, 2 order by 3 desc;

-- Platformy: komputer, Android, iPhone/iPad (puste: starsza wersja gry)
select coalesce(platform, '?') as platforma,
  count(*) as sesje, count(*) filter (where starts > 0) as z_biegiem,
  round((percentile_cont(0.5) within group (order by seconds) / 60)::numeric, 1) as mediana_minut
from public.sessions group by 1 order by 2 desc;
