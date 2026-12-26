import { ONLINE } from '../online/config';
import { TRACKS } from '../sim/tracks';
import { escape } from './escape';
import { LEVELS } from './riders';
import { RULES } from './rules';
import { soonHtml } from './soon';

/** Start to cztery kafelki w kolorach kasków. Sam i We dwóch mają własny ekran, reszta otwiera swoje okno. */
export const TILES = [
  { title: 'Sam', desc: 'Jeden bieg albo pełne zawody.' },
  { title: 'We dwóch', desc: 'Jeden komputer, ekran na pół.' },
  { title: 'Online', desc: 'Pokój ze znajomymi albo publiczny.' },
  { title: 'Profil', desc: 'Nick, kraj i kevlar.' },
];

/** Na telefonie nie ma gry we dwóch; pełne zawody mają za to własny kafelek. */
const PHONE_TILES = [
  { title: 'Sam', desc: 'Jeden bieg z trzema rywalami.' },
  { title: 'Turniej', desc: 'Pełne zawody indywidualne.' },
  TILES[2]!,
  TILES[3]!,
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
  /** otwarte okno: sterowanie albo zasady */
  help: false | 'keys' | 'rules';
  /** indeks w QUALITY */
  quality?: number;
  /** null: gość; nick albo „Konto”; brak pola: konta wyłączone */
  account?: string | null;
  /** układ telefonu */
  phone?: boolean;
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
        <dt>R / Esc</dt><dd>od nowa / wstecz</dd>
        <dt>M</dt><dd>dźwięk włącz / wyłącz</dd>
      </dl>
      <button data-help>Zamknij (Esc)</button>
    </div>
  </div>`;

const TOUCH_HELP = `
  <div class="help" role="dialog" aria-label="Sterowanie">
    <div class="sheet">
      <h2>Sterowanie</h2>
      <dl>
        <dt>START</dt><dd>rusz, gdy taśma pójdzie w górę; dalej silnik ciągnie sam</dd>
        <dt>◀ ▶</dt><dd>skręt; im dłużej trzymasz, tym głębiej</dd>
        <dt>Góra</dt><dd>widok z kamery i menu</dd>
      </dl>
      <button data-help>Zamknij</button>
    </div>
  </div>`;

const rules = (phone?: boolean) => `
  <div class="help" role="dialog" aria-label="Zasady">
    <div class="sheet rules">
      <h2>Zasady</h2>
      <div class="text">${RULES}</div>
      <button data-help>Zamknij${phone ? '' : ' (Esc)'}</button>
    </div>
  </div>`;

const seg = (label: string, key: string, names: string[], chosen: number) =>
  `<div class="seg seg-${key}" role="group" aria-label="${label}"><span class="label">${label}</span><div>${names
    .map((name, i) => `<button data-${key}="${i}" aria-pressed="${i === chosen}">${name}</button>`)
    .join('')}</div></div>`;

function tile(v: MenuView, i: number) {
  const t = (v.phone ? PHONE_TILES : TILES)[i]!;
  // Online i Profil potrzebują serwera
  const off = i === 2 ? !ONLINE : i === 3 && v.account === undefined;
  const desc = i === 3 && v.account ? `Zalogowany: ${escape(v.account)}` : t.desc;
  return `<button class="gate gate${i + 1}${i === v.tile ? ' on' : ''}" data-tile="${i}"${off ? ' disabled' : ''}>
    <span class="no">${i + 1}</span>
    <span><span class="name">${t.title}</span><span class="desc">${off ? 'Niedostępne w tej wersji.' : desc}</span></span>
  </button>`;
}

const PRIVACY = '<a class="privacy" href="prywatnosc.html" target="_blank">Polityka prywatności</a>';

const TEASER = `<div class="teaser"><strong>Wkrótce</strong><p>Wyzwanie dnia, turnieje dla 16 osób i trening z duchami.</p><button data-soon>Zobacz</button></div>`;

function home(v: MenuView) {
  const tools = v.phone
    ? ''
    : `<div class="tools">
      <button class="wide" data-help="rules">Zasady</button>
      <button data-help="keys" aria-label="Sterowanie" title="Sterowanie">?</button>
      <button data-sound aria-pressed="${!v.muted}" aria-label="Dźwięk" title="Dźwięk (M)">${v.muted ? '<s>♪</s>' : '♪'}</button>
    </div>`;
  const foot = v.phone
    ? `<div class="foot">${PRIVACY}<button data-help="rules">Zasady</button><button data-help="keys">? Pomoc</button><button data-sound aria-pressed="${!v.muted}">Dźwięk: ${v.muted ? 'wył.' : 'wł.'}</button></div>`
    : PRIVACY;
  return `${tools}
    <h1>Żużel</h1>
    <div class="field">
      <div class="tape" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="gates">${TILES.map((_, i) => tile(v, i)).join('')}</div>
    </div>
    ${TEASER}
    ${foot}`;
}

const keys = (side: string, who: string, start: string, turn: string) =>
  `<div class="keys ${side}"><b>${who}</b><span>Start <kbd>${start}</kbd></span><span>Skręt <kbd>${turn}</kbd></span></div>`;

function setup(v: MenuView) {
  const duo = v.view === 'duo';
  const tour = v.phone && v.format === 1;
  const extra = duo
    ? `<div class="players">${keys('left', 'Lewa połowa', 'W', 'A D')}${keys('right', 'Prawa połowa', 'Spacja', '← →')}</div>`
    : v.phone
      ? ''
      : `${seg('Zawody', 'format', FORMATS, v.format)}<p class="note">${NOTES[v.format]}</p>`;
  const tracks = TRACKS.map((t) => `${t.name}<small>${t.desc}</small>`);
  return `<button class="back" data-back>‹ Wstecz <span class="key">(Esc)</span></button>
    <div class="panel">
      <h2 class="${duo || tour ? 'blue' : 'red'}">${duo ? 'We dwóch' : tour ? 'Turniej' : 'Sam'}</h2>
      ${extra}
      ${seg('Rywale', 'level', LEVELS, v.levels[duo ? 1 : 0]!)}
      ${seg('Tor', 'track', tracks, v.track ?? 0)}
      ${seg('Grafika', 'quality', QUALITY, v.quality ?? 0)}
      <button class="start" data-command="go"><span>Pod taśmę</span><kbd>Enter ↵</kbd></button>
      ${duo ? '' : soonHtml('challenge', 'ghosts')}
    </div>`;
}

export const menuHtml = (v: MenuView) =>
  `<div class="menu">${v.view === 'home' ? home(v) : setup(v)}</div>${v.help === 'rules' ? rules(v.phone) : v.help ? (v.phone ? TOUCH_HELP : HELP) : ''}`;
