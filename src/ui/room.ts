/** Okno pokoju: tworzenie, dołączanie i lobby. Natywny <dialog>: Esc i fokus działają same. */
import { NICK } from '../account/profile';
import { createRoom, joinRoom, listPublic, type Lobby } from '../online/lobby';
import { MIN_SEATS, parseCode, seatsFor, type PublicRoom } from '../online/room';
import { dot, LEVELS, RIDERS } from './riders';
import { standings } from '../sim/sim';
import type { State } from '../sim/types';
import { TRACKS } from '../sim/tracks';
import { escape } from './escape';
import './account.css';

const NICK_KEY = 'zuzel.nick';

const options = (names: string[], selected: number, first = 0) =>
  names.map((n, i) => `<option value="${i + first}"${i + first === selected ? ' selected' : ''}>${escape(n)}</option>`).join('');

export function lobbyHtml(lobby: Lobby) {
  const { state } = lobby;
  const host = state.members.find((m) => m.id === state.me)?.host ?? false;
  const { seats, waiting } = seatsFor(state.members, state.settings.max);
  const rows = seats
    .map((s, i) => `<li>${i + 1}. ${s.kind === 'bot' ? '<em>Bot</em>' : escape(s.nick)}${s.id === state.me ? ' (Ty)' : ''}${state.members.find((m) => m.id === s.id)?.host ? ' · gospodarz' : ''}</li>`)
    .join('');
  const settings = host
    ? `<label>Tor <select name="track">${options(TRACKS.map((t) => t.name), state.settings.track)}</select></label>
       <label>Boty <select name="level">${options(LEVELS, state.settings.level)}</select></label>
       <label>Pól <select name="max">${options(['2', '3', '4'], state.settings.max, MIN_SEATS)}</select></label>
       <label>Widoczność <select name="public"><option value="0"${state.settings.public ? '' : ' selected'}>Prywatny (tylko kod)</option><option value="1"${state.settings.public ? ' selected' : ''}>Publiczny (na liście)</option></select></label>`
    : `<p>Tor: ${escape(TRACKS[state.settings.track]?.name ?? '')} · Boty: ${escape(LEVELS[state.settings.level] ?? '')} · Pól: ${state.settings.max} · ${state.settings.public ? 'Publiczny' : 'Prywatny'}</p>`;
  return `<form>
    <h2>Pokój ${state.code}</h2>
    <p>Podaj znajomym ten kod. Dołączą w „Dołącz”, bez logowania.</p>
    <ul class="seats">${rows}</ul>
    ${waiting.length ? `<p>Czekają: ${waiting.map((m) => escape(m.nick)).join(', ')}</p>` : ''}
    ${settings}
    <output>${state.closed ? 'Gospodarz wyszedł. Pokój jest zamknięty.' : ''}</output>
    <div class="row">
      ${host && !state.closed ? '<button type="button" class="main" data-start>Start</button>' : '<button type="button" class="main" disabled>' + (state.closed ? 'Pokój zamknięty' : 'Czekaj na gospodarza') + '</button>'}
      <button type="button" data-leave>Wyjdź</button>
    </div>
  </form>`;
}

function entryHtml(join: boolean, nick: string) {
  return `<form>
    <h2>${join ? 'Dołącz' : 'Utwórz pokój'}</h2>
    <label>Nick <input name="nick" required minlength="3" maxlength="16" value="${escape(nick)}" autocomplete="off"></label>
    ${join ? '' : '<label>Widoczność <select name="public"><option value="0">Prywatny (tylko kod)</option><option value="1">Publiczny (na liście w „Dołącz”)</option></select></label>'}
    ${join ? '<label>Kod <input name="code" required maxlength="9" autocapitalize="characters" autocomplete="off" placeholder="np. K7M2Q"></label>' : ''}
    ${join ? '<p>Publiczne pokoje:</p><ul class="rooms"><li><em>Szukam…</em></li></ul>' : ''}
    <output></output>
    <div class="row">
      <button class="main">${join ? 'Dołącz' : 'Utwórz'}</button>
      <button type="button" data-close>Zamknij</button>
    </div>
  </form>`;
}

/** `defaultNick`: nick z konta, jeśli ktoś jest zalogowany; gość wpisuje własny. */
export interface RoomHooks {
  /** pokój utworzony albo dołączony: gra podpina się pod jego wiadomości */
  onLobby(lobby: Lobby): void;
  /** gospodarz kliknął Start */
  onStart(): void;
  /** wyszliśmy z pokoju (Esc, zamknięcie okna) */
  onLeave(): void;
}

export function createRoomDialog(
  defaultNick: () => string | undefined,
  defaults: () => { track: number; level: number },
  hooks: RoomHooks,
) {
  const dialog = document.createElement('dialog');
  dialog.className = 'account';
  document.body.append(dialog);
  // pisanie w polach nie może sterować grą
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  let lobby: Lobby | null = null;

  const say = (text: string) => {
    const out = dialog.querySelector('output');
    if (out) out.textContent = text;
  };
  const leave = () => {
    lobby?.leave();
    lobby = null;
  };
  const draw = () => lobby && (dialog.innerHTML = lobbyHtml(lobby));

  let stopList: (() => void) | null = null;
  const stopListing = () => {
    stopList?.();
    stopList = null;
  };
  const roomsHtml = (rooms: PublicRoom[]) =>
    rooms.length
      ? rooms.map((r) => `<li><button type="button" data-code="${r.code}">${r.code} · ${escape(r.host)} · ${escape(TRACKS[r.track]?.name ?? '')} · ${r.taken}/${r.max}</button></li>`).join('')
      : '<li><em>Brak publicznych pokoi. Wpisz kod od znajomego.</em></li>';

  /** Wyścig zamyka okno, ale zostajemy w pokoju. */
  let keep = false;
  dialog.addEventListener('close', () => {
    if (keep) {
      keep = false;
      return stopListing();
    }
    leave();
    hooks.onLeave();
    stopListing();
  });
  dialog.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const pick = t.closest<HTMLElement>('[data-code]');
    if (pick) {
      dialog.querySelector<HTMLInputElement>('input[name=code]')!.value = pick.dataset.code!;
      return;
    }
    if (t.closest('[data-start]')) return hooks.onStart();
    if (t.closest('[data-close],[data-leave]')) dialog.close();
  });
  dialog.addEventListener('change', (e) => {
    const input = e.target as HTMLSelectElement;
    if (!lobby || !['track', 'level', 'max', 'public'].includes(input.name)) return;
    lobby.configure({ [input.name]: input.name === 'public' ? input.value === '1' : Number(input.value) });
    draw();
  });
  dialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (lobby) return;
    const data = new FormData(e.target as HTMLFormElement);
    const nick = String(data.get('nick')).trim();
    if (!NICK.test(nick)) return say('Nick: 3–16 znaków (litery, cyfry, spacja, _ . -).');
    const raw = data.get('code');
    const code = raw === null ? null : parseCode(String(raw));
    if (raw !== null && !code) return say('Kod ma 5 znaków, np. K7M2Q.');
    say('Łączenie…');
    try {
      localStorage.setItem(NICK_KEY, nick);
    } catch {
      /* tryb prywatny */
    }
    try {
      const l = code ? await joinRoom(code, nick, draw) : await createRoom(nick, draw);
      if (!dialog.open) return l.leave(); // okno zamknięto w trakcie łączenia
      lobby = l;
      hooks.onLobby(l);
      stopListing();
      if (!code) l.configure({ ...defaults(), public: data.get('public') === '1' });
      draw();
    } catch (err) {
      say((err as Error).message);
    }
  });

  return {
    lobby: () => lobby,
    /** Chowa okno na czas wyścigu, bez wychodzenia z pokoju. */
    hide() {
      if (!dialog.open) return;
      keep = true;
      dialog.close();
    },
    /** Wraca do lobby po wyścigu. */
    show() {
      if (!lobby || dialog.open) return;
      draw();
      dialog.showModal();
    },
    /** Wychodzi z pokoju i zamyka okno. */
    leave() {
      if (dialog.open) dialog.close();
      else leave();
    },
    open(join: boolean) {
      leave();
      let nick = defaultNick() ?? '';
      try {
        nick ||= localStorage.getItem(NICK_KEY) ?? '';
      } catch {
        /* brak pamięci */
      }
      stopListing();
      dialog.innerHTML = entryHtml(join, nick);
      dialog.showModal();
      if (join)
        void listPublic((rooms) => {
          const ul = dialog.querySelector('.rooms');
          if (ul && !lobby) ul.innerHTML = roomsHtml(rooms);
        }).then((stop) => (dialog.open ? (stopList = stop) : stop()));
    },
  };
}

/** Wyniki wyścigu online: nicki zamiast „Ty/lewy/prawy”. `nicks[i]`: kto jedzie motocyklem i. */
export function onlineResultsHtml(state: State, nicks: (string | undefined)[], me: number, host: boolean) {
  const rows = standings(state)
    .map((i, place) => {
      const b = state.bikes[i]!;
      const time = b.finishTime !== null ? `${b.finishTime.toFixed(2)} s` : b.excluded ? 'wykluczony' : b.fallen ? 'upadek' : 'nie ukończył';
      const best = b.lapTimes.length ? `${Math.min(...b.lapTimes).toFixed(2)} s` : '–';
      const who = nicks[i] === undefined ? 'Bot' : escape(nicks[i]!);
      return `<tr class="${i === me ? 'me' : ''}"><td>${place + 1}</td><td>${dot(RIDERS[i]!.color)}${who}${i === me ? ' (Ty)' : ''}</td><td>${time}</td><td>${best}</td></tr>`;
    })
    .join('');
  return `<div class="card">
    <h2>Wyniki biegu</h2>
    <table><tr><th></th><th>Zawodnik</th><th>Czas</th><th>Najlepsze okr.</th></tr>${rows}</table>
    <div class="row">
      <button class="main" data-command="go">Wróć do pokoju (Enter)</button>
      <button data-command="menu">Wyjdź z pokoju (Esc)</button>
    </div>
    <p>${host ? 'Kolejny bieg zaczniesz przyciskiem Start w pokoju.' : 'Gospodarz zaczyna kolejny bieg w pokoju.'}</p></div>`;
}
