import { ENABLED } from '../account/config';
import { TRACKS } from '../sim/tracks';
import { escape } from './escape';
import { LEVELS } from './riders';

/** Tryby to cztery pola startowe; kolory jak kaski. Na razie gotowy jest tylko pierwszy. */
export const MODES = [
  { title: 'Single player', desc: 'Ty kontra trzech rywali. 4 okrążenia.', ready: true, levels: true },
  { title: 'Split screen', desc: 'Dwóch graczy, jeden komputer.', ready: true, levels: true },
  { title: 'Utwórz pokój', desc: 'Zostań gospodarzem i podaj znajomym kod.', ready: ENABLED, levels: false },
  { title: 'Dołącz', desc: 'Wybierz pokój z listy albo wpisz kod.', ready: ENABLED, levels: false },
];

/** `modes`: w których trybach format już działa. */
export const FORMATS = [
  { label: 'Jeden bieg', modes: [0, 1, 2, 3] },
  { label: 'Pełne zawody', modes: [0] },
];

export interface Selection {
  mode: number;
  format: number;
}

export const canStart = (s: Selection) => MODES[s.mode]!.ready && FORMATS[s.format]!.modes.includes(s.mode);

export interface MenuView extends Selection {
  /** Poziom rywali osobno dla każdego trybu z botami. */
  levels: number[];
  /** indeks w TRACKS */
  track?: number;
  muted: boolean;
  help: boolean;
  /** null: gość; nick albo „Konto”; brak pola: konta wyłączone */
  account?: string | null;
}

const HELP = `
  <div class="help" role="dialog" aria-label="Sterowanie">
    <div class="sheet">
      <h2>Sterowanie</h2>
      <dl>
        <dt>Enter</dt><dd>pod taśmę</dd>
        <dt>Spacja</dt><dd>rusz, gdy taśma pójdzie w górę</dd>
        <dt>← →</dt><dd>skręt; im dłużej, tym głębiej (w menu: wybór pola)</dd>
        <dt>↑ ↓</dt><dd>w menu: wybór toru</dd>
        <dt>W, A D</dt><dd>split screen: start i skręt lewego gracza (prawy: spacja i strzałki)</dd>
        <dt>1–3</dt><dd>poziom rywali</dd>
        <dt>C</dt><dd>widok z trybuny</dd>
        <dt>R / Esc</dt><dd>od nowa / menu</dd>
        <dt>M</dt><dd>dźwięk włącz / wyłącz</dd>      </dl>
      <button data-help>Zamknij (Esc)</button>
    </div>
  </div>`;

export function menuHtml(v: MenuView) {
  const gates = MODES.map((m, i) => {
    const on = i === v.mode;
    const levels =
      on && m.levels
        ? `<div class="levels" role="group" aria-label="Poziom rywali">${LEVELS.map(
            (name, l) => `<button data-level="${l}" aria-pressed="${l === v.levels[i]}">${name}</button>`,
          ).join('')}</div>`
        : '';
    return `<div class="gate gate${i + 1}${on ? ' on' : ''}">
      <button class="pick" data-mode="${i}" aria-pressed="${on}">
        <span class="top"><span class="no">${i + 1}</span><span class="tag">${m.ready ? 'Graj teraz' : 'Wkrótce'}</span></span>
        <span class="name">${m.title}</span>
        <span class="desc">${m.desc}</span>
      </button>${levels}
    </div>`;
  }).join('');

  const formats = FORMATS.map(
    (f, i) =>
      `<button data-format="${i}" aria-pressed="${i === v.format}">${f.label}${f.modes.includes(v.mode) ? '' : '<em>Wkrótce</em>'}</button>`,
  ).join('');

  const tracks = TRACKS.map(
    (t, i) => `<button data-track="${i}" aria-pressed="${i === (v.track ?? 0)}">${t.name}<small>${t.desc}</small></button>`,
  ).join('');

  const ready = canStart(v);
  return `<div class="menu">
    <div class="tools">
      ${v.account === undefined ? '' : `<button data-account>${v.account === null ? 'Zaloguj przez Google' : escape(v.account)}</button>`}
      <button data-help>Sterowanie</button>
      <button data-sound aria-pressed="${!v.muted}">Dźwięk: ${v.muted ? 'wył.' : 'wł.'}</button>
    </div>
    <h1>Żużel</h1>
    <div class="field">
      <div class="tape" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="gates">${gates}</div>
    </div>
    <div class="options">
      <div class="formats" role="group" aria-label="Format">${formats}</div>
      <div class="tracks" role="group" aria-label="Tor"><span>Tor ↑↓</span>${tracks}</div>
    </div>
    <button class="start" data-command="go"${ready ? '' : ' disabled'}>
      <span>${ready ? 'Pod taśmę' : 'Wkrótce'}</span>${ready ? '<kbd>Enter ↵</kbd>' : ''}
    </button>
  </div>${v.help ? HELP : ''}`;
}
