/**
 * Strona „Wkrótce”: co przygotowujemy i co da Premium. Sama informacja, niczego tu się nie kupuje.
 * Bez cen i dat, dopóki nie są pewne; to, co obiecuje, musi zgadzać się z późniejszym Premium.
 */
import { cupSvg, medalSvg, starSvg } from './awards';
import ghostRecord from './pictures/duch-rekordzista.webp';
import ghostOwn from './pictures/duch-ty.webp';
import bike from './pictures/motocykl.webp';
import './account.css';
import './soonPage.css';

const card = (picture: string, name: string, text: string, points: string[]) =>
  `<section class="lane"><span class="picture">${picture}</span><h3>${name}</h3><p>${text}</p><ul>${points.map((p) => `<li>${p}</li>`).join('')}</ul></section>`;

const gain = (picture: string, name: string, text: string) => `<li><span>${picture}</span><div><h4>${name}</h4><p>${text}</p></div></li>`;

const ask = (question: string, answer: string) => `<div><dt>${question}</dt><dd>${answer}</dd></div>`;

const YES = '<b role="img" aria-label="tak">✓</b>';
const NO = '<span role="img" aria-label="nie">–</span>';
const COMPARE = [
  ['Obecne tryby, tory i pokoje online', YES, YES],
  ['Trening z dwoma duchami', YES, YES],
  ['Wyzwanie dnia i lista dnia', YES, YES],
  ['Ranking miesiąca', 'Podgląd i własne punkty', 'Miejsce na liście'],
  ['Medale i Finał miesiąca', NO, YES],
  ['Rekordy torów', 'Podgląd i własne rekordy', 'Miejsce na liście'],
  ['Puchar Par', 'Jazda z partnerem', 'Zgłaszanie pary'],
  ['Turniej na 16 osób', 'Dołączanie', 'Zakładanie'],
  ['Kevlar', 'Kolory i 4 wzory', 'Także nowe wzory'],
  ['Malowanie motocykla', NO, YES],
  ['Gwiazdka przy nicku', NO, YES],
];
const compare = `<table><thead><tr><td></td><th scope="col">Darmowe</th><th scope="col">Premium</th></tr></thead><tbody>${COMPARE.map(
  ([name, free, premium]) => `<tr><th scope="row">${name}</th><td>${free}</td><td>${premium}</td></tr>`,
).join('')}</tbody></table>`;

export const soonPageHtml = () => `<form>
  <button type="button" class="back" data-close>‹ Wstecz <span class="key">(Esc)</span></button>
  <div class="panel coming">
    <h2 class="yellow">Wkrótce</h2>
    <p class="lead">Nad tym pracujemy. Wszystko, w co grasz dziś, zostaje darmowe.</p>

    <h3>Nowe dla wszystkich, za darmo</h3>
    <div class="cards">
      ${card(medalSvg(84), 'Wyzwanie dnia', 'Jeden tor dziennie, ten sam dla wszystkich.', [
        'Trzy próby, liczy się najlepszy czas',
        'Od razu widzisz swoje miejsce na liście dnia',
        'Jutro nowy tor i nowa szansa',
      ])}
      ${card(cupSvg(false, 84), 'Turnieje dla 16 osób', 'Dwadzieścia biegów, baraż i finał, jak na prawdziwych zawodach.', [
        'Wchodzisz z linku od znajomego, bez konta',
        'Cztery biegi jadą naraz, więc nie czekasz długo',
        'Między seriami tabela i czat, wolne pola zajmują boty',
      ])}
      ${card(`<img src="${ghostRecord}" alt=""><img src="${ghostOwn}" alt="">`, 'Trening z duchami', 'Sam na torze, a obok dwa duchy.', [
        'Twój rekord pokazuje, gdzie dziś zyskujesz',
        'Rekordzista toru pokazuje, jak jedzie najszybszy',
        'Bez limitu przejazdów',
      ])}
    </div>

    <h3>Premium: jedź o coś więcej</h3>
    <div class="lane gains"><img src="${bike}" alt=""><ul>
      ${gain(starSvg(40), 'Motocykl, który inni poznają', 'Własne malowanie, nowe wzory kevlaru i gwiazdka przy nicku. Rywale widzą to w każdym biegu online.')}
      ${gain(medalSvg(52), 'Medal, który zostaje', 'Wyzwania dnia dają punkty do rankingu miesiąca. Liczy się 20 najlepszych dni, więc możesz mieć przerwy. Podium dostaje medal do profilu, na zawsze.')}
      ${gain(cupSvg(false, 48), 'Finał miesiąca', 'Najlepsza szesnastka, wyłoniona z rankingu Wyzwań dnia, jedzie na żywo o puchar. Jeden wieczór, jeden zwycięzca.')}
      ${gain('<strong aria-hidden="true">16</strong>', 'Twój turniej, goście nie płacą', 'Wybierasz tor, termin i kto może wejść. Jedna osoba z Premium wystarczy, żeby pojechało szesnaście.')}
      ${gain(cupSvg(true, 48), 'Puchar Par', 'Zgłaszasz parę i jedziecie pięć meczów dwa na dwa. Partner nie potrzebuje Premium.')}
      ${gain('<strong aria-hidden="true">1.</strong>', 'Nick na liście rekordów', 'Twój najlepszy czas trafia na listę toru, a rekordzista jedzie jako duch w treningu wszystkich graczy.')}
    </ul></div>
    <p class="fair"><b>Premium nie daje szybszego motocykla.</b> Na torze wszyscy mają ten sam sprzęt i te same szanse.</p>

    <h3>Co będzie darmowe, a co w Premium</h3>
    <div class="lane">${compare}</div>

    <h3>Pytania</h3>
    <dl class="lane">
      ${ask('Czy coś, co mam dziś, stanie się płatne?', 'Nie. Obecne tryby, tory, pokoje online, kolory i wzory kevlaru zostają darmowe.')}
      ${ask('Kiedy to będzie?', 'Po kolei, gdy każda część będzie gotowa. Zaczynamy od nowości dla wszystkich.')}
      ${ask('Ile będzie kosztować Premium?', 'Cenę podamy przed startem. Zapłacisz raz za wybrany okres, nic nie odnowi się samo.')}
      ${ask('Czy muszę mieć konto?', 'Do jazdy i turnieju z linku nie. Konto przyda się do rankingów, medali i Premium.')}
    </dl>
  </div>
</form>`;

export function createSoonDialog() {
  const dialog = document.createElement('dialog');
  dialog.className = 'page';
  document.body.append(dialog);
  // klawisze przewijają stronę, a nie sterują menu pod spodem
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-close]')) dialog.close();
  });
  return {
    open() {
      // treść dopiero teraz, żeby obrazy nie pobierały się przy starcie gry
      if (!dialog.innerHTML) dialog.innerHTML = soonPageHtml();
      dialog.showModal();
      dialog.scrollTop = 0;
    },
  };
}
