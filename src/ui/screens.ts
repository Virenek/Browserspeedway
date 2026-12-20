import type { Command } from '../input/keyboard';
import { standings } from '../sim/sim';
import type { State } from '../sim/types';
import { TRACKS } from '../sim/tracks';
import { canStart, menuHtml, MODES, type MenuView } from './menu';
import './menu.css';
import { dot, RIDERS } from './riders';

interface Sound {
  muted(): boolean;
  toggle(): void;
  onChange(listener: () => void): void;
}

/** Menu i ekran wyników. Przyciski startu i powrotu wysyłają te same komendy co klawiatura. */
export function createScreens(onCommand: (c: Command) => void, sound: Sound, level: number, onAccount?: () => void) {
  const root = document.getElementById('screen')!;
  const menu: MenuView & { track: number } = { mode: 0, format: 0, track: 0, levels: [level, level], muted: false, help: false };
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
    else if (data.account !== undefined) onAccount?.();
    else if (data.track !== undefined) onCommand({ track: Number(data.track) });
    else if (data.mode !== undefined) pickMode(Number(data.mode));
    else if (data.format !== undefined) {
      menu.format = Number(data.format);
      drawMenu();
    } else if (data.level !== undefined) onCommand({ level: Number(data.level) });
    else if (data.help !== undefined) {
      menu.help = !menu.help;
      drawMenu();
    } else if (data.sound !== undefined) sound.toggle();
    else if (data.abandon !== undefined) {
      // drugie kliknięcie potwierdza
      if (data.sure !== undefined) onCommand('abandon');
      else {
        data.sure = '';
        button!.textContent = 'Na pewno? Kliknij jeszcze raz';
      }
    }
  });
  addEventListener('keydown', (e) => {
    if (inMenu && !menu.help && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
      e.preventDefault();
      const step = e.code === 'ArrowUp' ? -1 : 1;
      return onCommand({ track: (menu.track + step + TRACKS.length) % TRACKS.length });
    }
    if (!inMenu || menu.help || (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight')) return;
    pickMode(menu.mode + (e.code === 'ArrowLeft' ? -1 : 1));
  });
  sound.onChange(() => {
    if (inMenu) drawMenu();
  });

  return {
    /** Gotowy ekran (turniej). */
    page(html: string) {
      inMenu = false;
      show(html);
    },
    hide() {
      inMenu = false;
      root.style.display = 'none';
    },
    canStart: () => !menu.help && canStart(menu),
    /** Co wybrano w menu: liczba graczy i poziom rywali tego trybu. */
    selection: () => ({
      mode: menu.mode,
      players: menu.mode === 1 ? 2 : 1,
      level: menu.levels[menu.mode] ?? level,
      track: menu.track,
      tournament: menu.format === 1,
    }),
    setTrack(next: number) {
      menu.track = next;
      if (inMenu) drawMenu();
    },
    /** Przycisk konta w menu; undefined go chowa. */
    setAccount(label: string | null | undefined) {
      menu.account = label;
      if (inMenu) drawMenu();
    },
    setLevel(next: number) {
      if (menu.mode < menu.levels.length) menu.levels[menu.mode] = next;
      if (inMenu) drawMenu();
    },
    menu() {
      inMenu = true;
      menu.help = false;
      drawMenu();
    },
    results(state: State, players: number) {
      inMenu = false;
      const rows = standings(state)
        .map((i, place) => {
          const b = state.bikes[i]!;
          const time = b.finishTime !== null ? `${b.finishTime.toFixed(2)} s` : b.excluded ? 'wykluczony' : b.fallen ? 'upadek' : 'nie ukończył';
          const best = b.lapTimes.length ? `${Math.min(...b.lapTimes).toFixed(2)} s` : '–';
          const who = i >= players ? '' : players === 1 ? ' (Ty)' : i === 0 ? ' (lewy)' : ' (prawy)';
          return `<tr class="${i < players ? 'me' : ''}"><td>${place + 1}</td><td>${dot(RIDERS[i]!.color)}${RIDERS[i]!.name}${who}</td><td>${time}</td><td>${best}</td></tr>`;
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
