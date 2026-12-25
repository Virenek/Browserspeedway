/** Ekrany turnieju jako HTML. */
import { ENTRANTS, PLAYER } from '../competition/riders';
import {
  classification,
  MAIN_HEATS,
  nextHeat,
  type Heat,
  type Result,
  type Tournament,
} from '../competition/tournament';
import { TRACKS } from '../sim/tracks';
import { dot, LEVELS, RIDERS } from './riders';

const STATUS = { placed: 'miejsce zaliczone', fallen: 'upadek', excluded: 'wykluczony', unfinished: 'nie ukończył', finished: '' };

const mine = (rider: number) => (rider === PLAYER ? ' class="me"' : '');

const heatTable = (result: Result) =>
  `<table><tr><th></th><th>Zawodnik</th><th>Czas</th><th>Pkt</th></tr>${result
    .map(
      (e, i) =>
        `<tr${mine(e.rider)}><td>${i + 1}</td><td>${dot(RIDERS[e.gate]!.color)}${ENTRANTS[e.rider]!.name}</td><td>${
          e.time === null ? STATUS[e.status] : `${e.time.toFixed(2)} s`
        }</td><td>${e.points}</td></tr>`,
    )
    .join('')}</table>`;

export const heatHtml = (title: string, result: Result) => `<div class="card">
  <h2>${title}: wyniki</h2>${heatTable(result)}
  <div class="row">
    <button class="main" data-command="go">Dalej <span class="key">(Enter)</span></button>
    <button data-command="menu">Menu <span class="key">(Esc)</span></button>
  </div></div>`;

export const computingHtml = (heat: Heat) =>
  `<div class="card"><h2>${heat.title}</h2><p>Jadą rywale…</p><div class="row"><button data-command="menu">Menu <span class="key">(Esc)</span></button></div></div>`;

function standingsHtml(t: Tournament) {
  const rows = classification(t)
    .map(
      (r, i) =>
        `<tr${mine(r.rider)}><td>${i + 1}</td><td>${t.numbers.indexOf(r.rider) + 1}</td><td>${ENTRANTS[r.rider]!.name}</td>` +
        `<td>${[0, 1, 2, 3, 4].map((k) => r.heats[k] ?? '·').join(' ')}</td><td><b>${r.points}</b></td></tr>`,
    )
    .join('');
  return `<table class="standings"><tr><th></th><th>Nr</th><th>Zawodnik</th><th>Biegi</th><th>Pkt</th></tr>${rows}</table>`;
}

function nextHtml(heat: Heat) {
  const riders = heat.riders
    .map((rider, gate) => `<li${mine(rider)}>${dot(RIDERS[gate]!.color)}${ENTRANTS[rider]!.name}<em>pole ${gate + 1}</em></li>`)
    .join('');
  return `<h3>Następny: ${heat.title}${heat.index < MAIN_HEATS ? ` z ${MAIN_HEATS}` : ''}</h3><ul class="lineup">${riders}</ul>`;
}

/** Program i tabela między biegami; po finale klasyfikacja końcowa. */
export function tournamentHtml(t: Tournament) {
  const heat = nextHeat(t);
  const last = t.results[t.results.length - 1];
  const side = heat || !last ? nextHtml(heat!) : `<h3>Zwycięzca: ${ENTRANTS[last[0]!.rider]!.name}</h3>${heatTable(last)}`;
  return `<div class="card tournament">
    <h2>Turniej indywidualny</h2>
    <p>${TRACKS[t.track]!.name} · ${LEVELS[t.level]}</p>
    <div class="columns">${standingsHtml(t)}<div>${side}</div></div>
    <p class="hint">Po 20 biegach miejsca 1–2 jadą w finale, a 3–6 w barażu o dwa pozostałe miejsca.</p>
    <div class="row">
      ${heat ? '<button class="main" data-command="go">Pod taśmę <span class="key">(Enter)</span></button>' : ''}
      <button data-command="menu">Menu <span class="key">(Esc)</span></button>
      <button data-abandon>${heat ? 'Porzuć turniej' : 'Nowy turniej'}</button>
    </div></div>`;
}
