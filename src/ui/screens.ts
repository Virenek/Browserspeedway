import type { Command } from '../input/keyboard';
import { standings } from '../sim/sim';
import type { State } from '../sim/types';
import { dot, LEVELS, RIDERS } from './riders';

/** Menu i ekran wyników. Przyciski wysyłają te same komendy co klawiatura. */
export function createScreens(onCommand: (c: Command) => void) {
  const root = document.getElementById('screen')!;
  // bez fokusu na przycisku, żeby Enter i spacja nie klikały go drugi raz
  root.addEventListener('mousedown', (e) => e.preventDefault());
  root.addEventListener('click', (e) => {
    const data = (e.target as HTMLElement).closest('button')?.dataset;
    if (data?.level !== undefined) onCommand({ level: Number(data.level) });
    else if (data?.command) onCommand(data.command as 'go' | 'menu');
  });
  const show = (html: string) => {
    root.innerHTML = `<div class="card">${html}</div>`;
    root.style.display = 'flex';
  };

  return {
    hide() {
      root.style.display = 'none';
    },
    menu(level: number) {
      const levels = LEVELS.map(
        (name, i) => `<button data-level="${i}" class="${i === level ? 'on' : ''}">${i + 1}. ${name}</button>`,
      ).join('');
      show(`
        <h1>Żużel</h1>
        <p>Jeden bieg · 4 zawodników · 4 okrążenia</p>
        <div class="row">${levels}</div>
        <button class="main" data-command="go">Pod taśmę (Enter)</button>
        <dl>
          <dt>Spacja</dt><dd>rusz, gdy taśma pójdzie w górę</dd>
          <dt>← →</dt><dd>skręt; im dłużej, tym głębiej</dd>
          <dt>C</dt><dd>widok z trybuny</dd>
          <dt>R / Esc</dt><dd>od nowa / menu</dd>
          <dt>M</dt><dd>dźwięk włącz / wyłącz</dd>
          <dt>P</dt><dd>strojenie fizyki</dd>
        </dl>`);
    },
    results(state: State) {
      const rows = standings(state)
        .map((i, place) => {
          const b = state.bikes[i]!;
          const time = b.finishTime !== null ? `${b.finishTime.toFixed(2)} s` : b.excluded ? 'wykluczony' : b.fallen ? 'upadek' : 'nie ukończył';
          const best = b.lapTimes.length ? `${Math.min(...b.lapTimes).toFixed(2)} s` : '–';
          return `<tr class="${i === 0 ? 'me' : ''}"><td>${place + 1}</td><td>${dot(i)}${RIDERS[i]!.name}</td><td>${time}</td><td>${best}</td></tr>`;
        })
        .join('');
      show(`
        <h2>Wyniki biegu</h2>
        <table><tr><th></th><th>Zawodnik</th><th>Czas</th><th>Najlepsze okr.</th></tr>${rows}</table>
        <div class="row">
          <button class="main" data-command="go">Następny bieg (Enter)</button>
          <button data-command="menu">Menu (Esc)</button>
        </div>`);
    },
  };
}
