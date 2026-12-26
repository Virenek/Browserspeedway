# Żużel (MVP)

```powershell
npm install
npm run dev      # http://localhost:5173
npm test
npm run build
```

## Publikacja
Gra jest pod https://speedwaygame.pl (i `www`). Po pushu na `main` buduje ją Cloudflare Pages
(projekt `browserspeedway`: `npm run build`, katalog `dist`, adres zapasowy `browserspeedway.pages.dev`).
Testy na `main` i w PR uruchamia `.github/workflows/testy.yml`; Cloudflare na nie nie czeka.
Stary adres na GitHub Pages tylko przenosi na nowy (`.github/stary-adres/`, `.github/workflows/pages.yml`).
Nowy adres gry trzeba dodać w Supabase (Authentication → URL Configuration), inaczej logowanie na niego nie wróci.

## Menu
Cztery kafelki w kolorach kasków: **Sam** (jeden bieg albo pełne zawody), **We dwóch** (split screen),
**Online** (pokoje) i **Profil** (logowanie, nick, kevlar). **← →** wybiera kafelek, **Enter** go otwiera, **Esc** wraca.
Sam i We dwóch mają ekran ustawień biegu; Online i Profil to ekrany w oknie na całą stronę.

## Turniej indywidualny
Na razie w single playerze. 16 zawodników, 20 biegów, punkty 3-2-1-0; każdy jedzie 5 razy
i z każdym spotyka się raz. Potem baraż miejsc 3–6 i finał (1–2 oraz dwaj z barażu).
Tor i poziom wybiera się przed turniejem. Biegi bez gracza liczy w tle ta sama symulacja,
po kilka naraz, już gdy gracz ogląda wyniki; tabela zmienia się po każdym.
Pierwszy falstart powtarza start, drugi w tym samym biegu wyklucza; biegu nie da się powtórzyć
klawiszem R. Turniej zapisuje się w przeglądarce po każdym biegu.

## Grafika
W ustawieniach biegu: **Auto**, **Niska**, **Średnia**, **Wysoka** (`src/render/quality.ts`). Poziomy zmieniają
tylko wygląd: rozdzielczość, cienie, szprycę, ostrość malowania, gęstość publiczności i drzew. Auto zaczyna od poziomu
dobranego do sprzętu (telefon: niski), a gdy w biegu spada płynność, schodzi niżej.

Sędziowie pokazują sygnały według dodatku FIM do wyścigów torowych: kierownik startu flagę żółtą
z czarnym krzyżem (ostatnie okrążenie), szachownicę (meta), czerwoną po falstarcie i przerwaniu biegu oraz tarczę w kolorze
kasku wykluczonego; sędziowie na łukach flagi czerwone.

`node scripts/zrzuty.mjs <katalog> <poziom>` (przy włączonym `npm run dev`, wymaga Chrome) robi zrzuty
i mierzy czas rysowania klatki. `node scripts/ujecia.mjs <katalog> --tor 0,2 --jakosc high,low` robi zdjęcia
z biegu botów ze stałych kamer (te same w każdym przebiegu), a z `--pomiar` mierzy też czas klatki.
`node scripts/poza.mjs` pokazuje z bliska sylwetkę jednego zawodnika w wybranym odcinku biegu.

## Tory
W menu przyciskami albo **↑ ↓**: stadion klasyczny (400 m), Toruń, Rybnik, Leszno i Wrocław.
Stadiony są odtworzone na oko ze zdjęć; proste i promienie łuków (a w Rybniku i Wrocławiu
także szerokości) to szacunek. Wymiary siedzą w `src/sim/tracks.ts`.

## Sterowanie
- **← →** w menu – wybór kafelka
- **Enter** – pod taśmę; **Spacja** – rusz, gdy taśma pójdzie w górę (wcześniej to falstart), dalej silnik ciągnie sam
- **← →** (przytrzymaj) – skręt; im dłużej, tym głębiej, a stuknięcie tylko lekko koryguje. Przeciwna strzałka szybko prostuje
- **1–3** – poziom trudności (przed startem)
- **Enter** po upadku lub mecie – od razu wyniki
- **Po własnym upadku** bieg można powtórzyć od razu, a w turnieju tylko raz na cały turniej (Esc nie cofa tam wyniku).
  Upadek z winy rywala rozstrzyga sędzia (niżej) i tej powtórki nie zużywa.
- **C** po upadku lub wykluczeniu online – kamera widza: z trybuny albo od przodu (na telefonie przycisk widoku)
- **R** – od nowa, **Esc** – menu, **P** – panel strojenia (tylko wersja deweloperska)

## Telefon
Gdy głównym wskaźnikiem jest palec (`pointer: coarse`), gra pokazuje przyciski i układ telefonu (`src/ui/device.ts`,
`src/ui/touch.ts`, `src/ui/mobile.css`): strzałki pod kciukami, **START** na środku (po ruszeniu znika), u góry widok
kamery i menu. W menu są Sam, Turniej, Online i Profil (bez gry we dwóch). Gra się w poziomie. Android przechodzi na
pełny ekran po wybraniu kafla w menu; iPhone ma go tylko z ikony na ekranie początkowym
(`public/manifest.webmanifest`). Laptop z dotykiem dostaje przyciski po dotknięciu. Na komputerze układ telefonu
włącza `?dotyk` w adresie (tylko `npm run dev`). W przeglądarce wbudowanej w Facebooka, Messengera i Instagrama ekran
zwykle zostaje w pionie, więc plansza „Obróć telefon” pokazuje tam strzałkę do menu z trzema kropkami (`src/ui/inApp.ts`).

## Split screen
Dwóch graczy i dwóch rywali, ekran podzielony na pół.

| | start | skręt |
|---|---|---|
| lewy (czerwony) | **W** | **A D** |
| prawy (niebieski) | **Spacja** | **← →** |

Klawisze Enter, R, Esc i 1–3 są wspólne.

## Zasady
- **Wewnętrzna linia:** oba koła za białą linią to wykluczenie. Wyjątek: wypchnięcie przez rywala albo ominięcie leżącego.
- **Banda:** dotknięcie trze i zwalnia, bo zawodnik na chwilę zamyka gaz; uderzenie chwieje motocyklem i zabiera prędkość, bardzo mocne wywraca.

- **Sędzia** (`src/sim/referee.ts`) działa sam, według dodatków FIM do wyścigów torowych (art. 10.13–10.21).
  Gracze czytają te zasady w menu pod **Zasady** (`src/ui/rules.ts`); po zmianie sędziego popraw oba opisy:
  - własny upadek nie przerywa biegu, także w pierwszym łuku;
  - po upadku z winy rywala bieg staje, a w powtórce z tych samych pól nie jedzie winny ani nikt, kto wypadł wcześniej;
  - gdy winnego nie widać, powtórka nikogo nie wyklucza, ale jest raz na bieg; potem leżący zachowuje miejsce, które miał;
  - na ostatnim okrążeniu, i gdy w powtórce nie miałby kto jechać, biegu się nie powtarza: winny odpada, a poszkodowany
    zachowuje miejsce i punkty.
- **Kto zawinił:** jadący jeden za drugim – ten z tyłu; jadący obok siebie – ten, kto w ostatniej chwili zjechał w stronę
  rywala o co najmniej 1 m bardziej (w pierwszym łuku 2 m). Kto wyprzedza, czyli przed chwilą był z tyłu, a nie obok, odpowiada,
  gdy sam zjechał na rywala o co najmniej 1 m; wyprzedzanemu w łuku nie liczy się 2 m ruchu w bok, bo tyle daje zwykły tor
  jazdy. Gdy żaden nie zjechał wyraźnie, winnego nie ma. Liczy się upadek do 1 s po kontakcie. Najechanie na kogoś, kto
  jedzie poniżej 60% prędkości najeżdżającego (np. po uderzeniu w bandę), jest bez winy, a popchnięty na kolejnego rywala
  nie odpowiada za to zderzenie.
- **Online** wynik jest od razu, gdy żaden człowiek już nie jedzie; resztę biegu botów gra dolicza w tle.

## HUD
Przy kolejności: **▲** rywal jest tyle sekund przed Tobą, **▼** tyle za Tobą.
Strzałki nad dolną krawędzią to rywale do 15 m za plecami, po tej stronie, po której jadą.

## Strojenie fizyki
Panel (klawisz **P**) zmienia wartości na żywo. Jest w `npm run dev`; w buildzie tylko z `VITE_DEV_PANEL=1`.
Bieg, w trakcie którego coś zmieniono, i każdy bieg na zmienionej fizyce jest nierankingowy. „Kopiuj ustawienia” wrzuca je
do schowka jako JSON; na stałe wpisuje się je w `src/sim/config.ts`.

| Objaw | Co ruszyć |
|---|---|
| za wolno się składa | `pogłębianie` w górę |
| za łatwo się przewrócić w łuku | `dalsze pogłębianie` w dół albo `próg uślizgu` w górę |
| wynosi na bandę | `przyczepność` lub `maks. uślizg` w górę |
| za długo się prostuje | `prostowanie` w górę |
| za mocno hamuje w łuku | `hamowanie ślizgiem` w dół |

## Układ kodu
- `src/sim/` – symulacja 120 Hz, bez Three.js i DOM (rywale w `sim/ai/`)
- `src/competition/` – zawodnicy, program biegów, punkty, zapis i biegi rywali liczone po kilka naraz w workerach
- `src/input/` – klawiatura i przyciski dotykowe → `{ throttle, steer }`
- `src/render/` – Three.js, tylko czyta stan
- `src/game/` – pętla i stany gry
- `src/ui/` – HUD i panel
- `src/account/` – logowanie, profil, zapis w chmurze i analityka

## Konta
Gość gra jak dotąd. Po zalogowaniu przez Google: nick, kraj i kevlar oraz turniej zapisany na koncie.
Baza i uprawnienia (RLS) są w `supabase/migrations/`; integracja GitHub w Supabase wdraża je z `main`.
Adres projektu i publiczny klucz są w `.env`; bez nich przycisk logowania się nie pokazuje.
Analityka nie ma identyfikatora gracza (sesja to losowy numer na czas otwartej karty), liczy tylko poza `npm run dev`; zapytania w `supabase/analityka.sql`.
Premium testowo, w SQL Editor:

```sql
insert into entitlements (user_id, premium_until, source)
select id, now() + interval '30 days', 'test' from auth.users where email = 'adres@przyklad.pl'
on conflict (user_id) do update set premium_until = excluded.premium_until;
```

## Zapis przejazdu
Gra nagrywa każdy bieg w pamięci: ziarno, obsadę i zmiany wejść (`src/sim/replay.ts`).
`replay(zapis)` rozgrywa go od nowa bez rysowania i daje te same czasy co do bitu, o ile zgadza się
`SIM_VERSION` i hash konfiguracji. Dlatego `src/sim/` używa własnych funkcji z `dmath.ts`.
Po zamierzonej zmianie fizyki: podbij `SIM_VERSION` i uruchom `npm run golden`.
`npm run test:browsers` porównuje Chromium, Firefoksa i WebKit (najpierw `npx playwright install`).

## Stan
MVP gotowe: menu, start spod taśmy, 4 okrążenia, 3 rywali i kolizje, wyniki, tor 400 m (14/20 m).
Później: pełny mecz (15 biegów, 3-2-1-0), zmienna nawierzchnia (`getGrip`).


## Zasoby
Pełna lista z licencjami: `CREDITS.md`.

`public/models/bike.glb` to własny model motocykla, budowany od zera skryptem `scripts/bike.py`
w Blenderze 5.3. Malowanie, brud i metal nakłada gra: `src/render/livery.ts` (wzór z barw zawodnika)
i `src/render/gear.ts` (jeden materiał na cały motocykl i kask).

`public/models/rider.glb` to ciało z paczki
[Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) (Quaternius, CC0),
bez twarzy i tekstur. `public/models/fan.glb` to jego lekka wersja dla publiczności; z tego samego
ciała są też sędziowie i medycy.

`public/textures/trees.webp` to drzewa wokół stadionu: `scripts/trees.py` hoduje je w Blenderze z gałęzi i liści,
a gra pokazuje ich obrazy zwrócone do kamery (`src/render/trees.ts`). Dalsze rzędy publiczności to też obrazy,
ale robione z modelu kibica przy starcie gry (`src/render/crowd.ts`). Bandę i tablice maluje `src/render/fence.ts`.

`public/models/kit.glb` to strój i kask jeźdźca: `scripts/rider.py` buduje je w Blenderze na szkielecie
z `rider.glb`, a barwy, szwy i nadruki każdego zawodnika nakłada gra (`src/render/suit.ts`).

Cień motocykla z zawodnikiem na średniej i wysokiej jakości daje mapa cieni (`src/render/light.ts`),
a na niskiej jego sylwetka rysowana na torze (`src/render/groundShadow.ts`).
Cień dachu, wysokich trybun i masztów jest nieruchomy: rysuje się raz przy wczytaniu toru (`src/render/stadiumShade.ts`).

Model motocykla powstaje z samego skryptu (`blender` musi być w PATH albo trzeba podać pełną ścieżkę);
zawodnik i publiczność z surowych plików w `assets-src/` (poza gitem; adresy w nagłówkach skryptów):

```powershell
npm run models:bike
npm run models:trees
npm run models:rider
npm run models:poses  # po zmianie pozy zawodnika w src/render/rider.ts
npm run models:kit    # po models:rider i models:poses
npm run models:fan    # po models:rider, z gotowego rider.glb
```

## Pokoje online
Kafelek Online działa bez logowania i bez Supabase. Pokoje obsługuje własny przekaźnik na Cloudflare
(`relay/worker.ts`, Durable Objects: jeden obiekt na pokój i jeden z listą publicznych); jego adres to `VITE_RELAY_URL`.
Kod pokoju ma 5 znaków bez I, L, O, 0, 1. Gospodarz ustawia tor, poziom botów i liczbę pól (2–4); jego ustawienia
idą razem z jego danymi, więc dołączający je widzą. Logika w `src/online/room.ts`, protokół w `src/online/wire.ts`,
sieć w `src/online/link.ts` i `src/online/lobby.ts`, ekrany w `src/ui/room.ts`.
Pokój może być prywatny (tylko kod) albo publiczny: ekran Online pokazuje publiczne z wolnymi miejscami.
Razem jadą tylko karty z `SIM_VERSION` gospodarza; numer jest w identyfikatorze gracza (`src/online/room.ts`), bo przekaźnik
nowe pole by zgubił. Kto ma starszą wersję, dostaje przycisk odświeżenia, po którym wraca do tego samego pokoju. Karty sprzed
numerów wersji tego przycisku nie mają: dostają wiadomość na czacie i wchodzą od nowa same.

Przekaźnik wdraża się osobno od gry. Gdy zmienia się protokół, najpierw przekaźnik, potem gra:

```powershell
npm run relay         # na tym komputerze, port 8787; łączy się z nim npm run dev
npx wrangler login    # raz, logowanie do Cloudflare
npm run relay:deploy  # online.speedwaygame.pl
```

Darmowy limit Cloudflare to 100 tys. żądań dziennie, a 20 wiadomości od graczy liczy się jako jedno żądanie:
minuta jazdy w czwórkę to ok. 120 żądań, czyli ok. 800 takich biegów dziennie. Po przekroczeniu online staje
do północy UTC, a reszta gry działa.

W pokoju jest czat (`src/online/chat.ts`): idzie kanałem pokoju i nigdzie nie jest zapisywany.
Gospodarz klika Start i wszyscy jadą ten sam bieg (2–4 pola, reszta to boty). Rollback: każdy liczy całą symulację u siebie,
sieć niesie tylko wejścia (gaz i skręt), a gdy przewidywanie rywala się myli, symulacja cofa się i liczy od nowa (`src/online/rollback.ts`).
Paczki idą przez pokój na przekaźniku (`src/online/match.ts`). Karta w tle liczy bieg dalej (zegar z workera). Kto wyjdzie w trakcie albo przez 5 s nie daje znaku życia, gdy wszyscy na niego czekają (np. uśpiony telefon), jedzie dalej bez gazu; wyjście gospodarza kończy bieg.

Mecz drużynowy: gospodarz wybiera w pokoju tryb, a drużyny 2 na 2 jadą 4 biegi (punkty 3-2-1-0, boty na wolnych
polach; gospodarz zamienia miejsca przed pierwszym biegiem i przed rewanżem). Zasady i składy
w `src/online/teams.ts`.
Falstart i przerwanie biegu przez sędziego: powtórkę zaczyna sama gra gospodarza (`makeRerun` w `src/online/match.ts`),
a kto wyszedł z pokoju albo odpadł, w niej nie jedzie.
