/** Ekrany Online i pokoju. Natywny <dialog> na cały ekran: Esc i fokus działają same. */
import { NICK } from '../account/profile';
import { createRoom, joinRoom, listPublic, type Lobby } from '../online/lobby';
import { MIN_SEATS, parseCode, seatsFor, type PublicRoom } from '../online/room';
import { dot, LEVELS, RIDERS } from './riders';
import { standings } from '../sim/sim';
import type { State } from '../sim/types';
import { TRACKS } from '../sim/tracks';
import { escape } from './escape';
import { soonHtml } from './soon';
import './account.css';

const NICK_KEY = 'zuzel.nick';

/** Ustawienie gospodarza jako rząd przycisków (radio, więc strzałki i czytnik ekranu działają same). */
const choice = (label: string, name: string, names: string[], selected: number, first = 0) =>
  `<div class="seg choice" role="radiogroup" aria-label="${label}"><span class="label">${label}</span><div>${names
    .map(
      (n, i) =>
        `<label><input type="radio" name="${name}" value="${i + first}" data-key="${name}${i + first}"${i + first === selected ? ' checked' : ''}><span>${escape(n)}</span></label>`,
    )
    .join('')}</div></div>`;

const screen = (leave: 'data-leave' | 'data-close', body: string) => `<form>
  <button type="button" class="back" ${leave}>‹ ${leave === 'data-leave' ? 'Wyjdź z pokoju' : 'Wstecz'} (Esc)</button>
  <div class="panel">${body}</div>
</form>`;

export function lobbyHtml(lobby: Lobby) {
  const { state } = lobby;
  const host = state.members.find((m) => m.id === state.me)?.host ?? false;
  const { seats, waiting } = seatsFor(state.members, state.settings.max);
  const rows = seats
    .map((s, i) => {
      const who = s.kind === 'bot' ? 'Bot' : `${escape(s.nick)}${s.id === state.me ? ' (Ty)' : ''}`;
      const note = s.kind === 'bot' ? 'wolne pole' : state.members.find((m) => m.id === s.id)?.host ? 'gospodarz' : '';
      return `<li style="border-color:${RIDERS[i]!.color}"><b>${i + 1}</b><span>${who}</span><small>${note}</small></li>`;
    })
    .join('');
  const { settings } = state;
  const controls = host
    ? choice('Tor', 'track', TRACKS.map((t) => t.name), settings.track) +
      choice('Boty', 'level', LEVELS, settings.level) +
      choice('Pola', 'max', ['2', '3', '4'], settings.max, MIN_SEATS) +
      choice('Pokój', 'public', ['Prywatny', 'Publiczny'], Number(settings.public))
    : `<div class="chips"><span>${escape(TRACKS[settings.track]?.name ?? '')}</span><span>Boty: ${escape(LEVELS[settings.level] ?? '')}</span><span>Pól: ${settings.max}</span><span>${settings.public ? 'Publiczny' : 'Prywatny'}</span></div>`;
  return screen(
    'data-leave',
    `<div class="room-code"><small>Kod pokoju</small><strong>${state.code}</strong><button type="button" data-copy="${state.code}" data-key="copy">Kopiuj kod</button></div>
    <ul class="seats">${rows}</ul>
    ${waiting.length ? `<p>Czekają: ${waiting.map((m) => escape(m.nick)).join(', ')}</p>` : ''}
    ${controls}
    <output>${state.closed ? 'Gospodarz wyszedł. Pokój jest zamknięty.' : ''}</output>
    ${
      host && !state.closed
        ? '<button class="primary" data-key="start">Start (Enter)</button>'
        : `<button type="button" class="primary" disabled>${state.closed ? 'Pokój zamknięty' : 'Czekaj na gospodarza'}</button>`
    }`,
  );
}

/** Dołączanie i nowy pokój obok siebie, nick wpisywany raz. */
export function entryHtml(nick: string) {
  return screen(
    'data-close',
    `<h2>Online</h2>
    <label class="field-row">Nick <input name="nick" required minlength="3" maxlength="16" value="${escape(nick)}" autocomplete="off"></label>
    <div class="columns2">
      <section class="lane">
        <h3>Dołącz</h3>
        <div class="code-row"><input name="code" aria-label="Kod pokoju" maxlength="9" autocapitalize="characters" autocomplete="off" placeholder="Kod, np. K7M2Q"><button name="action" value="join">Wejdź</button></div>
        <p>Otwarte pokoje:</p>
        <ul class="rooms"><li><em>Szukam…</em></li></ul>
      </section>
      <section class="lane">
        <h3>Nowy pokój</h3>
        <p>Dostaniesz kod dla znajomych. Tor, boty i liczbę pól ustawisz w pokoju.</p>
        <label class="check"><input type="checkbox" name="public">Pokaż na liście otwartych</label>
        <button class="primary" name="action" value="create">Utwórz pokój</button>
      </section>
    </div>
    ${soonHtml('onlineCup')}
    <output></output>`,
  );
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
  dialog.className = 'page';
  document.body.append(dialog);
  // pisanie w polach nie może sterować grą
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  let lobby: Lobby | null = null;
  let busy = false;

  const say = (text: string) => {
    const out = dialog.querySelector('output');
    if (out) out.textContent = text;
  };
  const leave = () => {
    lobby?.leave();
    lobby = null;
  };
  /** Po przerysowaniu fokus zostaje tam, gdzie był; za pierwszym razem staje na Start (Enter). */
  const draw = () => {
    if (!lobby) return;
    const key = dialog.querySelector<HTMLElement>(':focus')?.dataset.key ?? 'start';
    dialog.innerHTML = lobbyHtml(lobby);
    dialog.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus();
  };

  let stopList: (() => void) | null = null;
  const stopListing = () => {
    stopList?.();
    stopList = null;
  };
  const roomsHtml = (rooms: PublicRoom[]) =>
    rooms.length
      ? rooms.map((r) => `<li><button type="button" data-code="${r.code}"><span>${escape(r.host)} · ${escape(TRACKS[r.track]?.name ?? '')}</span><span>${r.taken}/${r.max}</span></button></li>`).join('')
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
      dialog.querySelector('form')!.requestSubmit(dialog.querySelector<HTMLButtonElement>('button[value=join]'));
      return;
    }
    const copy = t.closest<HTMLElement>('[data-copy]');
    if (copy) return void navigator.clipboard?.writeText(copy.dataset.copy!).then(() => (copy.textContent = 'Skopiowano'));
    if (t.closest('[data-leave]')) return exitRoom();
    if (t.closest('[data-close]')) dialog.close();
  });
  // Esc w pokoju wraca na ekran Online, a nie do startu
  dialog.addEventListener('cancel', (e) => {
    if (!lobby) return;
    e.preventDefault();
    exitRoom();
  });
  dialog.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    if (!lobby || !['track', 'level', 'max', 'public'].includes(input.name)) return;
    lobby.configure({ [input.name]: input.name === 'public' ? input.value === '1' : Number(input.value) });
    draw();
  });
  dialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (lobby) {
      if (dialog.querySelector('[data-key=start]')) hooks.onStart();
      return;
    }
    if (busy) return;
    const create = (e.submitter as HTMLButtonElement | null)?.value === 'create';
    const data = new FormData(e.target as HTMLFormElement);
    const nick = String(data.get('nick')).trim();
    if (!NICK.test(nick)) return say('Nick: 3–16 znaków (litery, cyfry, spacja, _ . -).');
    const code = create ? null : parseCode(String(data.get('code')));
    if (!create && !code) return say('Kod ma 5 znaków, np. K7M2Q.');
    say('Łączenie…');
    busy = true;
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
      if (!code) l.configure({ ...defaults(), public: data.get('public') !== null });
      draw();
    } catch (err) {
      say((err as Error).message);
    } finally {
      busy = false;
    }
  });

  const showEntry = () => {
    let nick = defaultNick() ?? '';
    try {
      nick ||= localStorage.getItem(NICK_KEY) ?? '';
    } catch {
      /* brak pamięci */
    }
    stopListing();
    dialog.innerHTML = entryHtml(nick);
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLInputElement>(nick ? 'input[name=code]' : 'input[name=nick]')!.focus();
    void listPublic((rooms) => {
      const ul = dialog.querySelector('.rooms');
      if (ul && !lobby) ul.innerHTML = roomsHtml(rooms);
    }).then((stop) => (dialog.open && !lobby ? (stopList = stop) : stop()));
  };
  const exitRoom = () => {
    leave();
    hooks.onLeave();
    if (dialog.open) showEntry(); // po wyścigu onLeave sam zamyka okno
  };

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
    open() {
      leave();
      showEntry();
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
