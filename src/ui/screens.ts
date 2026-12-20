import type { Command } from '../input/keyboard';
import { standings } from '../sim/sim';
import type { State } from '../sim/types';
import { canStart, menuHtml, MODES, type MenuView } from './menu';
import './menu.css';
import { dot, RIDERS } from './riders';

interface Sound {
  muted(): boolean;
  toggle(): void;
  onChange(listener: () => void): void;
}

/** Menu i ekran wyników. Przyciski startu i powrotu wysyłają te same komendy co klawiatura. */
export function createScreens(onCommand: (c: Command) => void, sound: Sound) {
  const root = document.getElementById('screen')!;
  const menu: MenuView = { mode: 0, format: 0, levels: [1, 1], muted: false, help: false };
  let inMenu = false;

  const show = (html: string) => {
    root.innerHTML = html;
    root.style.display = 'flex';
  };
  const drawMenu = () => show(menuHtml({ ...menu, muted: sound.muted() }));
  const pickMode = (mode: number) => {
    menu.mode = (mode + MODES.length) % MODES.length;
    drawMenu();
  };

  // bez fokusu na przycisku, żeby Enter i spacja nie klikały go drugi raz
  root.addEventListener('mousedown', (e) => e.preventDefault());
  root.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement).closest('button');
    const data = button?.dataset;
    if (!data) return;
    if (data.command) onCommand(data.command as 'go' | 'menu');
    else if (data.mode !== undefined) pickMode(Number(data.mode));
    else if (data.format !== undefined) {
      menu.format = Number(data.format);
      drawMenu();
    } else if (data.level !== undefined) {
      // poziom single playera zna też symulacja; pozostałe tryby na razie tylko go pamiętają
      if (menu.mode === 0) onCommand({ level: Number(data.level) });
      else {
        menu.levels[menu.mode] = Number(data.level);
        drawMenu();
      }
    } else if (data.help !== undefined) {
      menu.help = !menu.help;
      drawMenu();
    } else if (data.sound !== undefined) sound.toggle();
  });
  addEventListener('keydown', (e) => {
    if (!inMenu || menu.help || (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight')) return;
    pickMode(menu.mode + (e.code === 'ArrowLeft' ? -1 : 1));
  });
  sound.onChange(() => {
    if (inMenu) drawMenu();
  });

  return {
    hide() {
      inMenu = false;
      root.style.display = 'none';
    },
    canStart: () => !menu.help && canStart(menu),
    menu(level: number) {
      inMenu = true;
      menu.levels[0] = level;
      menu.help = false;
      drawMenu();
    },
    results(state: State) {
      inMenu = false;
      const rows = standings(state)
        .map((i, place) => {
          const b = state.bikes[i]!;
          const time = b.finishTime !== null ? `${b.finishTime.toFixed(2)} s` : b.excluded ? 'wykluczony' : b.fallen ? 'upadek' : 'nie ukończył';
          const best = b.lapTimes.length ? `${Math.min(...b.lapTimes).toFixed(2)} s` : '–';
          return `<tr class="${i === 0 ? 'me' : ''}"><td>${place + 1}</td><td>${dot(i)}${RIDERS[i]!.name}</td><td>${time}</td><td>${best}</td></tr>`;
        })
        .join('');
      show(`<div class="card">
        <h2>Wyniki biegu</h2>
        <table><tr><th></th><th>Zawodnik</th><th>Czas</th><th>Najlepsze okr.</th></tr>${rows}</table>
        <div class="row">
          <button class="main" data-command="go">Następny bieg (Enter)</button>
          <button data-command="menu">Menu (Esc)</button>
        </div></div>`);
    },
  };
}
