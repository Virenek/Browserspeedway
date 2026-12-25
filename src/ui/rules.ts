/**
 * Zasady dla graczy, okno w menu. Opisują to, co robi `src/sim/referee.ts` i `src/sim/rules.ts`:
 * po zmianie tam trzeba poprawić i ten tekst. Progi i nazwy przewinień są brane wprost z kodu.
 */
import { BEND_LINE, CLEAR, CLEAR_IN_FIRST_BEND } from '../sim/referee';
import { FAULTS } from './verdict';

const list = (rows: [string, string][]) => `<dl>${rows.map(([name, text]) => `<dt>${name}</dt><dd>${text}</dd>`).join('')}</dl>`;
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export const RULES = `
  <p>Sędzią jest gra. Zna dokładny ruch każdego motocykla i wszystkich ocenia tak samo, także boty.
    Wzorem są przepisy FIM, uproszczone tam, gdzie na prawdziwych zawodach decyduje człowiek.</p>

  <h3>Upadek</h3>
  ${list([
    ['Z własnej winy', 'Bieg trwa dalej bez Ciebie, także w pierwszym łuku. Poza grą online możesz go potem powtórzyć, w turnieju raz na całe zawody.'],
    ['Z winy rywala', 'Bieg staje. Powtórka rusza z tych samych pól, bez winnego.'],
    ['Bez jasnej winy', 'Powtórka bez wykluczenia, ale tylko raz na bieg. Następnym razem jedziecie dalej, a leżący zachowuje miejsce, które miał.'],
    ['Ostatnie okrążenie', 'Gdy zaczął je już pierwszy zawodnik, powtórki nie ma. Winny jest wykluczony, a poszkodowany zachowuje miejsce i punkty. Tak samo jest, gdy w powtórce zostałby jeden zawodnik albo same boty.'],
  ])}
  <p>Kto odpadł, zanim sędzia przerwał bieg, w powtórce nie jedzie.</p>

  <h3>Kto zawinił</h3>
  ${list([
    [capital(FAULTS.rear), 'Uderzasz w rywala, który jedzie przed Tobą tym samym torem jazdy. Nie dotyczy to kogoś, kto nagle bardzo zwolnił, np. po uderzeniu w bandę.'],
    [capital(FAULTS.pass), 'Nadjeżdżasz z tyłu, wyprzedzasz i zjeżdżasz na rywala, np. wchodzisz od wewnętrznej i wyjeżdżasz szeroko prosto w niego.'],
    [capital(FAULTS.side), 'Jedziecie obok siebie i to Ty zjeżdżasz w jego stronę.'],
    [capital(FAULTS.cut), 'Jesteś z przodu i zjeżdżasz rywalowi przed koło.'],
  ])}
  <p>Samo zbliżenie się to jeszcze nie wina: trzeba zjechać w stronę rywala o co najmniej ${CLEAR} m bardziej niż on w Twoją,
    a w tłoku pierwszego łuku o ${CLEAR_IN_FIRST_BEND} m. Mniejsza różnica to kontakt bez winnego.</p>
  <p>W łuku każdy schodzi do środka i wychodzi na zewnątrz, więc wyprzedzanemu ${BEND_LINE} m takiego ruchu się nie liczy.
    Odpowiada dopiero wtedy, gdy zjechał jeszcze mocniej albo gdy rywal jechał już obok niego.
    Kto został popchnięty na kolejnego rywala, za to zderzenie nie odpowiada.</p>

  <h3>Start i linia</h3>
  ${list([
    ['Falstart', 'Gaz przed podniesieniem taśmy powtarza start. W turnieju drugi falstart w tym samym biegu wyklucza.'],
    ['Biała linia', 'Oba koła za wewnętrzną linią to wykluczenie, a bieg trwa dalej. Wyjątek: rywal Cię wypchnął albo omijasz leżącego.'],
  ])}

  <h3>Punkty</h3>
  <p>W turnieju i meczu drużynowym za miejsca jest 3, 2, 1 i 0 punktów. Upadek z własnej winy i wykluczenie to 0.</p>`;
