import { ONLINE } from '../online/config';
import type { Command } from '../input/keyboard';
import { standings } from '../sim/sim';
import type { State } from '../sim/types';
import { phone } from './device';
import { TRACKS } from '../sim/tracks';
import { menuHtml, TILES, type MenuView } from './menu';
import './menu.css';
import { escape } from './escape';
import { dot, RIDERS } from './riders';
import { outcome } from './verdict';

interface Sound {
  muted(): boolean;
  toggle(): void;
  onChange(listener: () => void): void;
}

const AGAIN = '<button class="main" data-command="reset">Powtórz bieg <span class="key">(Enter)</span></button>';
const STOPPED = {
  own: { title: 'Upadek', text: 'Możesz od razu powtórzyć ten bieg.', buttons: `${AGAIN}<button data-command="results">Zobacz wyniki</button>` },
  tournament: {
    title: 'Upadek',
    text: 'Masz jedną powtórkę na cały turniej. Bez niej ten bieg kończysz z zerem punktów.',
    buttons: '<button class="main" data-command="go">Przyjmij 0 punktów <span class="key">(Enter)</span></button><button data-command="reset">Wykorzystaj powtórkę <span class="key">(R)</span></button>',
  },
};

/** Menu i ekran wyników. Przyciski startu i powrotu wysyłają te same komendy co klawiatura. */
export function createScreens(
  onCommand: (c: Command) => void,
  sound: Sound,
  level: number,
  open: { online(): void; profile(): void; soon(): void },
  graphics: { chosen: number; choose(index: number): void },
) {
  const root = document.getElementById('screen')!;
  const menu: MenuView & { track: number } = { view: 'home', tile: 0, format: 0, track: 0, levels: [level, level], muted: false, help: false, quality: graphics.chosen, phone };
  let inMenu = false;

  const show = (html: string) => {
    root.innerHTML = html;
    root.style.display = 'flex';
  };
  const drawMenu = () => show(menuHtml({ ...menu, muted: sound.muted() }));
  const pickTile = (tile: number) => {
    menu.tile = (tile + TILES.length) % TILES.length;
    drawMenu();
  };
  /** Kafelek: dwa pierwsze to ekrany menu, dwa następne mają własne okna. Na telefonie drugi to Turniej. */
  const enterTile = (tile: number) => {
    pickTile(tile);
    if (menu.tile === 2) return ONLINE ? open.online() : undefined;
    if (menu.tile === 3) return menu.account === undefined ? undefined : open.profile();
    menu.view = menu.tile === 1 && !phone ? 'duo' : 'solo';
    if (phone) menu.format = menu.tile;
    drawMenu();
  };
  const back = () => {
    if (menu.help) menu.help = false;
    else menu.view = 'home';
    drawMenu();
  };

  // bez fokusu na przycisku, żeby Enter i spacja nie klikały go drugi raz
  root.addEventListener('mousedown', (e) => e.preventDefault());
  root.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement).closest('button');
    const data = button?.dataset;
    if (!data) return;
    if (data.command) onCommand(data.command as 'go' | 'reset' | 'results' | 'menu');
    else if (data.back !== undefined) back();
    else if (data.soon !== undefined) open.soon();
    else if (data.track !== undefined) onCommand({ track: Number(data.track) });
    else if (data.quality !== undefined) {
      menu.quality = Number(data.quality);
      graphics.choose(menu.quality);
      drawMenu();
    } else if (data.tile !== undefined) enterTile(Number(data.tile));
    else if (data.format !== undefined) {
      menu.format = Number(data.format);
      drawMenu();
    } else if (data.level !== undefined) onCommand({ level: Number(data.level) });
    else if (data.help !== undefined) {
      menu.help = (data.help || false) as MenuView['help']; // bez wartości: „Zamknij”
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
    if (inMenu && menu.help && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
      e.preventDefault();
      root.querySelector('.help .text')?.scrollBy({ top: e.code === 'ArrowUp' ? -80 : 80 });
      return;
    }
    if (inMenu && !menu.help && menu.view !== 'home' && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
      e.preventDefault();
      const step = e.code === 'ArrowUp' ? -1 : 1;
      return onCommand({ track: (menu.track + step + TRACKS.length) % TRACKS.length });
    }
    if (!inMenu || menu.help || menu.view !== 'home' || (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight')) return;
    pickTile(menu.tile + (e.code === 'ArrowLeft' ? -1 : 1));
  });
  sound.onChange(() => {
    if (inMenu) drawMenu();
  });

  return {
    /** Gotowy ekran (turniej). Tabela odświeżana po każdym biegu rywali zostaje tam, gdzie gracz ją przewinął. */
    page(html: string) {
      inMenu = false;
      const card = () => root.querySelector('.card.tournament');
      const top = card()?.scrollTop ?? 0;
      show(html);
      card()?.scrollTo(0, top);
    },
    hide() {
      inMenu = false;
      root.style.display = 'none';
    },
    /** Enter w menu: na starcie otwiera kafelek (null), na ekranie ustawień zwraca, co pojechać. */
    go() {
      if (menu.help) return null;
      if (menu.view === 'home') {
        enterTile(menu.tile);
        return null;
      }
      const duo = menu.view === 'duo';
      return {
        players: duo ? 2 : 1,
        level: menu.levels[duo ? 1 : 0] ?? level,
        track: menu.track,
        tournament: !duo && menu.format === 1,
      };
    },
    /** Esc w menu: zamyka pomoc albo wraca na start. */
    back,
    setTrack(next: number) {
      menu.track = next;
      if (inMenu) drawMenu();
    },
    /** Stan konta na kafelku Profil; undefined go wyłącza. */
    setAccount(label: string | null | undefined) {
      menu.account = label;
      if (inMenu) drawMenu();
    },
    setLevel(next: number) {
      if (menu.view !== 'home') menu.levels[menu.view === 'duo' ? 1 : 0] = next;
      if (inMenu) drawMenu();
    },
    menu() {
      inMenu = true;
      menu.help = false;
      drawMenu();
    },
    /** Plansza po upadku: własnym, własnym w turnieju albo takim, po którym sędzia przerwał bieg (`verdict`). */
    stopped(kind: keyof typeof STOPPED | { verdict: string }) {
      inMenu = false;
      const [heading = '', ...lines] = typeof kind === 'object' ? kind.verdict.split('\n').map(escape) : [];
      const { title, text, buttons } = typeof kind === 'object' ? { title: heading, text: lines.join('<br>'), buttons: AGAIN } : STOPPED[kind];
      show(`<div class="card">
        <h2>${title}</h2>
        <p>${text}</p>
        <div class="row">${buttons}${kind === 'tournament' ? '' : '<button data-command="menu">Menu <span class="key">(Esc)</span></button>'}</div></div>`);
    },
    results(state: State, players: number) {
      inMenu = false;
      const rows = standings(state)
        .map((i, place) => {
          const b = state.bikes[i]!;
          const time = outcome(b);
          const best = b.lapTimes.length ? `${Math.min(...b.lapTimes).toFixed(2)} s` : '–';
          const who = i >= players ? '' : players === 1 ? ' (Ty)' : i === 0 ? ' (lewy)' : ' (prawy)';
          return `<tr class="${i < players ? 'me' : ''}"><td>${place + 1}</td><td>${dot(RIDERS[i]!.color)}${RIDERS[i]!.name}${who}</td><td>${time}</td><td>${best}</td></tr>`;
        })
        .join('');
      show(`<div class="card">
        <h2>Wyniki biegu</h2>
        <table><tr><th></th><th>Zawodnik</th><th>Czas</th><th>Najlepsze okr.</th></tr>${rows}</table>
        <div class="row">
          <button class="main" data-command="go">Następny bieg <span class="key">(Enter)</span></button>
          <button data-command="menu">Menu <span class="key">(Esc)</span></button>
        </div></div>`);
    },
  };
}
