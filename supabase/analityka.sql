-- Do wklejenia w SQL Editor. 'visit' idzie raz dziennie z przeglądarki, więc liczy graczy, a nie wejścia.
select at::date as dzien,
  count(*) filter (where type = 'visit' and days = 0) as nowi,
  count(*) filter (where type = 'visit' and days > 0) as wracajacy,
  count(*) filter (where type = 'visit' and days >= 7) as po_tygodniu,
  count(*) filter (where type = 'start') as biegi,
  count(*) filter (where type = 'finish') as ukonczone
from public.events group by 1 order by 1 desc;

-- tryby i tory
select mode, track, count(*) filter (where type = 'start') as start, count(*) filter (where type = 'finish') as meta
from public.events where type <> 'visit' group by 1, 2 order by 3 desc;
