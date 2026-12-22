import { ENABLED } from '../account/config';
import { TRACKS } from '../sim/tracks';
import { escape } from './escape';
import { LEVELS } from './riders';
import { soonHtml } from './soon';

/** Start to cztery kafelki w kolorach kasków. Sam i We dwóch mają własny ekran, reszta otwiera swoje okno. */
export const TILES = [
  { title: 'Sam', desc: 'Jeden bieg albo pełne zawody.' },
  { title: 'We dwóch', desc: 'Jeden komputer, ekran na pół.' },
  { title: 'Online', desc: 'Pokój ze znajomymi albo publiczny.' },
  { title: 'Profil', desc: 'Nick, kraj i kevlar.' },
];

export const FORMATS = ['Jeden bieg', 'Pełne zawody'];
/** w tej samej kolejności co CHOICES w render/quality.ts */
export const QUALITY = ['Auto', 'Niska', 'Średnia', 'Wysoka'];
const NOTES = ['4 okrążenia przeciwko trzem rywalom.', '16 zawodników, 20 biegów, potem baraż i finał.'];

export interface MenuView {
  view: 'home' | 'solo' | 'duo';
  /** wybrany kafelek na starcie */
  tile: number;
  format: number;
  /** poziom rywali osobno dla: sam, we dwóch */
  levels: number[];
  /** indeks w TRACKS */
  track?: number;
  muted: boolean;
  help: boolean;
  /** indeks w QUALITY */
  quality?: number;
  /** null: gość; nick albo „Konto”; brak pola: konta wyłączone */
  account?: string | null;
}

const HELP = `
  <div class="help" role="dialog" aria-label="Sterowanie">
    <div class="sheet">
      <h2>Sterowanie</h2>
      <dl>
        <dt>Enter</dt><dd>dalej / pod taśmę</dd>
        <dt>Spacja</dt><dd>rusz, gdy taśma pójdzie w górę</dd>
        <dt>← →</dt><dd>skręt; im dłużej, tym głębiej (w menu: wybór kafelka)</dd>
        <dt>↑ ↓</dt><dd>w menu: wybór toru</dd>
        <dt>W, A D</dt><dd>we dwóch: start i skręt lewego gracza (prawy: spacja i strzałki)</dd>
        <dt>1–3</dt><dd>poziom rywali</dd>
        <dt>C</dt><dd>widok z trybuny</dd>
        <dt>R / Esc</dt><dd>od nowa / wstecz</dd>
        <dt>M</dt><dd>dźwięk włącz / wyłącz</dd>
      </dl>
      <button data-help>Zamknij (Esc)</button>
    </div>
  </div>`;

const seg = (label: string, key: string, names: string[], chosen: number) =>
  `<div class="seg" role="group" aria-label="${label}"><span class="label">${label}</span><div>${names
    .map((name, i) => `<button data-${key}="${i}" aria-pressed="${i === chosen}">${name}</button>`)
    .join('')}</div></div>`;

function tile(v: MenuView, i: number) {
  const t = TILES[i]!;
  // Online i Profil potrzebują serwera
  const off = i === 2 ? !ENABLED : i === 3 && v.account === undefined;
  const desc = i === 3 && v.account ? `Zalogowany: ${escape(v.account)}` : t.desc;
  return `<button class="gate gate${i + 1}${i === v.tile ? ' on' : ''}" data-tile="${i}"${off ? ' disabled' : ''}>
    <span class="no">${i + 1}</span>
    <span><span class="name">${t.title}</span><span class="desc">${off ? 'Niedostępne w tej wersji.' : desc}</span></span>
  </button>`;
}

function home(v: MenuView) {
  return `<div class="tools">
      <button data-help aria-label="Sterowanie" title="Sterowanie">?</button>
      <button data-sound aria-pressed="${!v.muted}" aria-label="Dźwięk" title="Dźwięk (M)">${v.muted ? '<s>♪</s>' : '♪'}</button>
    </div>
    <h1>Żużel</h1>
    <div class="field">
      <div class="tape" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="gates">${TILES.map((_, i) => tile(v, i)).join('')}</div>
    </div>
    <a class="privacy" href="prywatnosc.html" target="_blank">Polityka prywatności</a>`;
}

const keys = (side: string, who: string, start: string, turn: string) =>
  `<div class="keys ${side}"><b>${who}</b><span>Start <kbd>${start}</kbd></span><span>Skręt <kbd>${turn}</kbd></span></div>`;

function setup(v: MenuView) {
  const duo = v.view === 'duo';
  const extra = duo
    ? `<div class="players">${keys('left', 'Lewa połowa', 'W', 'A D')}${keys('right', 'Prawa połowa', 'Spacja', '← →')}</div>`
    : `${seg('Zawody', 'format', FORMATS, v.format)}<p class="note">${NOTES[v.format]}</p>`;
  const tracks = TRACKS.map((t) => `${t.name}<small>${t.desc}</small>`);
  return `<button class="back" data-back>‹ Wstecz (Esc)</button>
    <div class="panel">
      <h2 class="${duo ? 'blue' : 'red'}">${duo ? 'We dwóch' : 'Sam'}</h2>
      ${extra}
      ${seg('Rywale', 'level', LEVELS, v.levels[duo ? 1 : 0]!)}
      ${seg('Tor', 'track', tracks, v.track ?? 0)}
      ${seg('Grafika', 'quality', QUALITY, v.quality ?? 0)}
      <button class="start" data-command="go"><span>Pod taśmę</span><kbd>Enter ↵</kbd></button>
      ${duo ? '' : soonHtml('ranking', 'ghost')}
    </div>`;
}

export const menuHtml = (v: MenuView) =>
  `<div class="menu">${v.view === 'home' ? home(v) : setup(v)}</div>${v.help ? HELP : ''}`;
