/** Decyzje sędziego słowami. Czysty tekst: nicki przychodzą z sieci, więc HTML składa dopiero ekran. */
import type { Bike, Fault, Incident } from '../sim/types';

export const FAULTS: Record<Fault, string> = {
  rear: 'najechanie od tyłu',
  side: 'zjechanie na rywala',
  cut: 'zajechanie drogi',
  pass: 'niebezpieczne wyprzedzanie',
};

/** Pierwsza linia to tytuł. `name(i)`: jak nazwać zawodnika na motocyklu i. */
export function stopText({ rider, cause, by, how }: Incident, name: (i: number) => string): string {
  if (cause !== 'foul') return 'Bieg przerwany\nKontakt bez winnego\nPowtórka bez wykluczenia';
  return `Bieg przerwany\nWykluczenie: ${name(by!)} (${FAULTS[how!]})\nUpadek: ${name(rider)}\nPowtórka z tych samych pól`;
}

/** Dlaczego mój bieg się skończył; pusty tekst, gdy sędzia nie miał w tym udziału. */
export function outText(me: number, b: Bike, incidents: Incident[], name: (i: number) => string): string {
  if (b.absent) return b.excluded ? 'Wykluczenie\nPowtórka jedzie bez Ciebie' : 'Upadek przed przerwaniem biegu\nPowtórka jedzie bez Ciebie';
  const foul = incidents.find((i) => i.cause === 'foul' && i.by === me);
  if (b.excluded && foul) return `Wykluczenie!\nZa ${FAULTS[foul.how!]}: upadek, ${name(foul.rider)}`;
  const own = incidents.find((i) => i.rider === me);
  if (b.placed !== null) return `Upadek ${own?.cause === 'unclear' ? 'bez jasnej' : 'nie z Twojej'} winy\nSędzia zalicza miejsce: ${b.placed + 1}.`;
  if (b.fallen && own?.cause === 'own' && own.how) return `Upadek!\nKontakt z Twojej winy: ${FAULTS[own.how]}`;
  return '';
}

/** Czas na mecie albo powód, dla którego go nie ma. */
export function outcome(b: Bike): string {
  if (b.finishTime !== null) return `${b.finishTime.toFixed(2)} s`;
  if (b.placed !== null) return 'miejsce zaliczone';
  return b.excluded ? 'wykluczony' : b.fallen ? 'upadek' : 'nie ukończył';
}
