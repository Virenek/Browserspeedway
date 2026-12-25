/** Ekrany Online i pokoju. Natywny <dialog> na cały ekran: Esc i fokus działają same. */
import { NICK } from '../account/profile';
import { addLine, CHAT_MAX, chatLine, cleanChat, type ChatLine } from '../online/chat';
import { createRoom, joinRoom, listPublic, Outdated, returnToRoom, type Comeback, type Lobby } from '../online/lobby';
import { MIN_SEATS, parseCode, seatsFor, type Mode, type PublicRoom } from '../online/room';
import { addHeat, arrange, emptyMatch, HEATS, isLocked, isOver, swap, TEAM_NAMES, type MatchScore } from '../online/teams';
import { dot, LEVELS, RIDERS } from './riders';
import { isPlaced, standings } from '../sim/sim';
import type { State } from '../sim/types';
import { TRACKS } from '../sim/tracks';
import { escape } from './escape';
import { soonHtml } from './soon';
import { outcome } from './verdict';
import './account.css';

const NICK_KEY = 'zuzel.nick';
/** Dokąd wrócić po odświeżeniu strony; pamięć jednej karty, więc druga tego nie przejmie. */
const BACK_KEY = 'zuzel.powrot';

function saveComeback(back: Comeback) {
  try {
    sessionStorage.setItem(BACK_KEY, JSON.stringify(back));
  } catch {
    /* bez pamięci gracz wpisze kod sam */
  }
}

/** Zapis zrobiła poprzednia wersja gry, więc zanim go użyjemy, sprawdzamy jego kształt. */
export function parseComeback(text: string | null): Comeback | null {
  try {
    const back = JSON.parse(text ?? 'null');
    const host = back?.host;
    const known = typeof back?.code === 'string' && typeof back.nick === 'string';
    return known && (!host || (typeof host.id === 'string' && Array.isArray(host.settings?.seats))) ? back : null;
  } catch {
    return null;
  }
}

function takeComeback(): Comeback | null {
  try {
    const text = sessionStorage.getItem(BACK_KEY);
    sessionStorage.removeItem(BACK_KEY);
    return parseComeback(text);
  } catch {
    return null;
  }
}

/** Ustawienie gospodarza jako rząd przycisków (radio, więc strzałki i czytnik ekranu działają same). */
const choice = (label: string, name: string, names: string[], selected: number, first = 0) =>
  `<div class="seg choice" role="radiogroup" aria-label="${label}"><span class="label">${label}</span><div>${names
    .map(
      (n, i) =>
        `<label><input type="radio" name="${name}" value="${i + first}" data-key="${name}${i + first}"${i + first === selected ? ' checked' : ''}><span>${escape(n)}</span></label>`,
    )
    .join('')}</div></div>`;

const screen = (leave: 'data-leave' | 'data-close', body: string) => `<form>
  <button type="button" class="back" ${leave}>‹ ${leave === 'data-leave' ? 'Wyjdź<span class="key"> z pokoju</span>' : 'Wstecz'} <span class="key">(Esc)</span></button>
  <div class="panel ${leave === 'data-leave' ? 'lobby' : 'entry'}">${body}</div>
</form>`;

const MODES: { value: Mode; title: string; desc: string }[] = [
  { value: 'bieg', title: 'Szybki bieg', desc: 'Każdy na siebie, jeden bieg, 2–4 pola.' },
  { value: 'mecz', title: 'Mecz drużynowy', desc: `2 na 2, ${HEATS} biegi, liczy się wynik drużyny.` },
];

const modeCards = (selected: Mode) =>
  `<div class="modes" role="radiogroup" aria-label="Tryb">${MODES.map(
    (m) =>
      `<label><input type="radio" name="mode" value="${m.value}" data-key="mode-${m.value}"${m.value === selected ? ' checked' : ''}><span><b>${m.title}</b>${m.desc}</span></label>`,
  ).join('')}</div>`;

/** Mecz zawsze ma cztery pola. */
const modePatch = (mode: Mode) => (mode === 'mecz' ? { mode, max: 4 } : { mode });

const scoreText = (m: MatchScore) => `${m.score[0]} : ${m.score[1]}`;

const winner = (m: MatchScore) =>
  m.score[0] === m.score[1] ? 'Remis' : `Wygrywają ${TEAM_NAMES[m.score[0] > m.score[1] ? 0 : 1]}`;

/** Dwie kolumny drużyn. `picked`: pole zaznaczone przez gospodarza do zamiany. */
function teamsHtml(lobby: Lobby, host: boolean, picked: number | null) {
  const { members, settings, me } = lobby.state;
  const seats = arrange(members, settings.seats);
  const locked = isLocked(settings.match);
  const mine = seats.indexOf(me);
  const seat = (i: number) => {
    const member = members.find((m) => m.id === seats[i]);
    const who = member ? `${escape(member.nick)}${member.id === me ? ' (Ty)' : ''}` : 'Bot';
    const note = settings.match.heat ? `${settings.match.points[i]} pkt` : member?.host ? 'gospodarz' : member ? '' : 'wolne';
    const canPick = !locked && (host || (!member && mine >= 0));
    return `<li><button type="button" data-seat="${i}" data-key="seat${i}" style="border-color:${RIDERS[i]!.color}" aria-pressed="${picked === i}"${canPick ? '' : ' disabled'}><span>${who}</span><small>${note}</small></button></li>`;
  };
  const hint = locked ? '' : host ? 'Kliknij dwa pola, żeby zamienić je miejscami.' : 'Możesz przejść na wolne pole.';
  return `<div class="teams">${TEAM_NAMES.map(
    (name, t) => `<section><h3>${name}</h3><ul>${seat(t * 2)}${seat(t * 2 + 1)}</ul></section>`,
  ).join('')}</div>${hint ? `<p>${hint}</p>` : ''}`;
}

const chatLinesHtml = (lines: ChatLine[]) =>
  lines.length
    ? lines.map((l) => `<li${l.mine ? ' class="mine"' : ''}><b>${escape(l.nick)}:</b> ${escape(l.text)}</li>`).join('')
    : '<li><em>Napisz do pozostałych, np. żeby umówić start.</em></li>';

const chatHtml = (lines: ChatLine[], closed: boolean) => `<section class="chat">
    <ul aria-label="Czat" aria-live="polite">${chatLinesHtml(lines)}</ul>
    <div><input name="chat" data-key="chat" aria-label="Wiadomość na czacie" maxlength="${CHAT_MAX}" autocomplete="off" enterkeyhint="send" placeholder="Wiadomość"${closed ? ' disabled' : ''}><button type="button" data-send data-key="send"${closed ? ' disabled' : ''}>Wyślij</button></div>
  </section>`;

/** Co powiedzieć, gdy w pokoju spotkały się różne wersje gry. */
function updateText({ update, others }: Lobby['state']) {
  if (update === 'me') return 'Wyszła nowa wersja gry. Odśwież, a wrócisz do tego pokoju.';
  if (update === 'host') return 'Gospodarz ma starszą wersję gry. Pojedziecie razem, gdy ją odświeży.';
  if (update === 'others') return `Mają starszą wersję gry i muszą ją odświeżyć: ${others.map((m) => escape(m.nick)).join(', ')}`;
  return '';
}

const chatLabel = (unread: number) => (unread ? `Czat · ${unread}` : 'Czat');

export function lobbyHtml(lobby: Lobby, picked: number | null = null, chat: ChatLine[] = [], unread = 0) {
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
  const team = settings.mode === 'mecz';
  const { match } = settings;
  const score =
    team && match.heat
      ? `<p class="score"><strong>${scoreText(match)}</strong>${isOver(match) ? winner(match) : `Rozegrano ${match.heat} z ${HEATS}`}</p>`
      : '';
  const startLabel = !team ? 'Start' : isOver(match) ? 'Rewanż' : match.heat ? `Bieg ${match.heat + 1} z ${HEATS}` : 'Start meczu';
  const modeControl = host
    ? choice('Tryb', 'mode', MODES.map((m) => m.title), MODES.findIndex((m) => m.value === settings.mode))
    : '';
  const controls = host
    ? modeControl +
      choice('Tor', 'track', TRACKS.map((t) => t.name), settings.track) +
      choice('Boty', 'level', LEVELS, settings.level) +
      (team ? '' : choice('Pola', 'max', ['2', '3', '4'], settings.max, MIN_SEATS)) +
      choice('Pokój', 'public', ['Prywatny', 'Publiczny'], Number(settings.public))
    : `<div class="chips"><span>${MODES.find((m) => m.value === settings.mode)!.title}</span><span>${escape(TRACKS[settings.track]?.name ?? '')}</span><span>Boty: ${escape(LEVELS[settings.level] ?? '')}</span>${team ? '' : `<span>Pól: ${settings.max}</span>`}<span>${settings.public ? 'Publiczny' : 'Prywatny'}</span></div>`;
  const start = `<button class="primary" data-key="start">${startLabel} <span class="key">(Enter)</span></button>${
    team && isLocked(match) ? '<button type="button" class="link" data-abort>Przerwij mecz</button>' : ''
  }`;
  const wait = `<button type="button" class="primary" disabled>${state.closed ? 'Pokój zamknięty' : 'Czekaj na gospodarza'}</button>`;
  // gospodarz zachowuje Start: numer wersji podaje gość, więc inaczej ktoś obcy mógłby mu zablokować pokój
  const outdated = !state.closed && state.update === 'me';
  const refresh = (look: string) => `<button type="button" class="${look}" data-refresh data-key="refresh">Odśwież grę</button>`;
  return screen(
    'data-leave',
    `<div class="room-code"><small>Kod pokoju</small><strong>${state.code}</strong><button type="button" data-copy="${state.code}" data-key="copy">Kopiuj kod</button></div>
    <button type="button" class="chat-toggle" data-chat data-key="chat-toggle">${chatLabel(unread)}</button>
    <div class="room-left">
    ${score}
    ${team ? teamsHtml(lobby, host && !state.closed, picked) : `<ul class="seats">${rows}</ul>`}
    ${waiting.length ? `<p>Czekają: ${waiting.map((m) => escape(m.nick)).join(', ')}</p>` : ''}
    </div>
    <div class="room-right">${controls}</div>
    ${chatHtml(chat, state.closed)}
    <output>${state.closed ? 'Gospodarz wyszedł. Pokój jest zamknięty.' : updateText(state)}${outdated && host ? refresh('refresh') : ''}</output>
    ${host && !state.closed ? start : outdated ? refresh('primary') : wait}`,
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
        ${modeCards('bieg')}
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
  let chat: ChatLine[] = [];
  let unread = 0; // wiadomości przy zwiniętym czacie (telefon)

  const showUnread = () => {
    const button = dialog.querySelector('[data-chat]');
    if (button) button.textContent = chatLabel(unread);
  };

  const say = (text: string) => {
    const out = dialog.querySelector('output');
    if (out) out.textContent = text;
  };
  const leave = () => {
    lobby?.leave();
    lobby = null;
    chat = [];
    unread = 0;
    dialog.classList.remove('chat-open');
  };
  let picked: number | null = null;
  /** Po przerysowaniu fokus zostaje tam, gdzie był; za pierwszym razem staje na Start (Enter) albo na odświeżeniu gry. */
  const draw = () => {
    if (!lobby) return;
    const key = dialog.querySelector<HTMLElement>(':focus')?.dataset.key ?? 'start';
    // niewysłana wiadomość i kursor przeżywają przerysowanie
    const old = dialog.querySelector<HTMLInputElement>('input[name=chat]');
    dialog.innerHTML = lobbyHtml(lobby, picked, chat, unread);
    const input = dialog.querySelector<HTMLInputElement>('input[name=chat]')!;
    if (old) {
      input.value = old.value;
      input.setSelectionRange(old.selectionStart, old.selectionEnd);
    }
    const focus = dialog.querySelector<HTMLElement>(`[data-key="${key}"]`) ?? dialog.querySelector<HTMLElement>('[data-refresh]');
    focus?.focus();
    scrollChat();
  };
  const scrollChat = () => {
    const log = dialog.querySelector('.chat ul');
    if (log) log.scrollTop = log.scrollHeight;
  };
  /** Nowa wiadomość podmienia samą listę, żeby nie przerywać pisania. */
  const hear = (l: Lobby, message: unknown) => {
    const line = chatLine(message, [...l.state.members, ...l.state.others], l.state.me);
    if (!line || l !== lobby) return;
    chat = addLine(chat, line);
    if (!line.mine && !dialog.classList.contains('chat-open')) {
      unread++;
      showUnread();
    }
    const log = dialog.querySelector('.chat ul');
    if (log) log.innerHTML = chatLinesHtml(chat);
    scrollChat();
  };
  const sendChat = () => {
    const input = dialog.querySelector<HTMLInputElement>('input[name=chat]');
    const text = cleanChat(input?.value);
    if (!lobby || !input || !text) return;
    const message = { t: 'chat', id: lobby.state.me, text };
    lobby.send(message);
    hear(lobby, message); // własne wiadomości nie wracają z serwera
    input.value = '';
    input.focus();
  };

  let stopList: (() => void) | null = null;
  const stopListing = () => {
    stopList?.();
    stopList = null;
  };
  const roomsHtml = (rooms: PublicRoom[]) =>
    rooms.length
      ? rooms.map((r) => `<li><button type="button" data-code="${r.code}"><span>${escape(r.host)} · ${escape(TRACKS[r.track]?.name ?? '')}</span><span>${r.mode === 'mecz' ? 'mecz · ' : ''}${r.taken}/${r.max}</span></button></li>`).join('')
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
    if (t.closest('[data-refresh]')) {
      const back = lobby?.pause() ?? refused;
      if (back) saveComeback(back);
      return location.reload();
    }
    if (t.closest('[data-send]')) return sendChat();
    if (t.closest('[data-chat]')) {
      dialog.classList.toggle('chat-open');
      unread = 0;
      scrollChat();
      return showUnread();
    }
    const seat = t.closest<HTMLElement>('[data-seat]');
    if (seat && lobby) {
      const to = Number(seat.dataset.seat);
      const { members, settings, me } = lobby.state;
      if (!members.find((m) => m.id === me)?.host) return lobby.send({ t: 'move', id: me, to });
      if (picked === null) picked = to;
      else {
        if (picked !== to) lobby.configure({ seats: swap(arrange(members, settings.seats), picked, to) });
        picked = null;
      }
      return draw();
    }
    if (t.closest('[data-abort]') && lobby) {
      lobby.configure({ match: emptyMatch() });
      return draw();
    }
    if (t.closest('[data-close]')) dialog.close();
  });
  // Enter na czacie wysyła wiadomość, a nie startuje biegu
  dialog.addEventListener('keydown', (e) => {
    const input = e.target as HTMLInputElement;
    if (e.key !== 'Enter' || input.name !== 'chat') return;
    e.preventDefault();
    if (!e.isComposing) sendChat();
  });
  // Esc w pokoju wraca na ekran Online, a nie do startu
  dialog.addEventListener('cancel', (e) => {
    if (!lobby) return;
    e.preventDefault();
    exitRoom();
  });
  dialog.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    if (!lobby || !['mode', 'track', 'level', 'max', 'public'].includes(input.name)) return;
    if (input.name === 'mode') {
      picked = null;
      lobby.configure({ ...modePatch(MODES[Number(input.value)]!.value), match: emptyMatch() });
    } else lobby.configure({ [input.name]: input.name === 'public' ? input.value === '1' : Number(input.value) });
    draw();
  });
  /** pokój, do którego nie weszliśmy, bo gospodarz ma nowszą wersję gry */
  let refused: Comeback | null = null;
  /** Łączy i wchodzi do pokoju; błąd pokazuje na ekranie Online. */
  const enter = async (connect: () => Promise<Lobby>, target: Comeback | null, ready?: (l: Lobby) => void) => {
    say('Łączenie…');
    busy = true;
    refused = null;
    try {
      const l = await connect();
      if (!dialog.open) return l.leave(); // okno zamknięto w trakcie łączenia
      lobby = l;
      hooks.onLobby(l);
      l.onMessage((m) => hear(l, m));
      stopListing();
      ready?.(l);
      draw();
    } catch (err) {
      say((err as Error).message);
      if (err instanceof Outdated) {
        refused = target;
        const out = dialog.querySelector('output');
        out?.insertAdjacentHTML('beforeend', ' <button type="button" class="refresh" data-refresh>Odśwież i wejdź do pokoju</button>');
        out?.querySelector('button')!.focus();
      }
    } finally {
      busy = false;
    }
  };
  dialog.addEventListener('submit', (e) => {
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
    try {
      localStorage.setItem(NICK_KEY, nick);
    } catch {
      /* tryb prywatny */
    }
    if (code) void enter(() => joinRoom(code, nick, draw), { code, nick });
    else
      void enter(
        () => createRoom(nick, draw),
        null,
        (l) => l.configure({ ...defaults(), ...modePatch(data.get('mode') as Mode), public: data.get('public') !== null }),
      );
  });

  const showEntry = (back?: Comeback) => {
    let nick = back?.nick ?? defaultNick() ?? '';
    try {
      nick ||= localStorage.getItem(NICK_KEY) ?? '';
    } catch {
      /* brak pamięci */
    }
    stopListing();
    dialog.innerHTML = entryHtml(nick);
    if (!dialog.open) dialog.showModal();
    if (back) dialog.querySelector<HTMLInputElement>('input[name=code]')!.value = back.code;
    dialog.querySelector<HTMLInputElement>(nick ? 'input[name=code]' : 'input[name=nick]')!.focus();
    stopList = listPublic((rooms) => {
      const ul = dialog.querySelector('.rooms');
      if (ul && !lobby) ul.innerHTML = roomsHtml(rooms);
    });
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
      scrollChat(); // przed otwarciem okna lista nie ma wysokości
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
    /** Na starcie gry: wraca do pokoju, z którego wyszliśmy, żeby odświeżyć stronę. */
    resume() {
      const back = takeComeback();
      if (!back) return;
      showEntry(back);
      void enter(() => returnToRoom(back, draw), back);
    },
  };
}

/** Stan meczu po zakończonym biegu; każdy liczy go z tego samego stanu symulacji. */
export const matchAfter = (state: State, team: { before: MatchScore; positions: number[] }) =>
  addHeat(team.before, {
    places: standings(state),
    finished: state.bikes.map(isPlaced),
    positions: team.positions,
  });

/** Wyniki wyścigu online: nicki zamiast „Ty/lewy/prawy”. `nicks[i]`: kto jedzie motocyklem i. */
export function onlineResultsHtml(
  state: State,
  nicks: (string | undefined)[],
  me: number,
  host: boolean,
  /** mecz: wynik sprzed tego biegu i pozycja każdego motocykla */
  team?: { before: MatchScore; positions: number[] },
) {
  const after = team && matchAfter(state, team);
  const colour = (i: number) => RIDERS[team ? team.positions[i]! : i]!.color;
  const more = after && !isOver(after);
  const rows = standings(state)
    .map((i, place) => {
      const b = state.bikes[i]!;
      const time = outcome(b);
      const best = b.lapTimes.length ? `${Math.min(...b.lapTimes).toFixed(2)} s` : '–';
      const who = nicks[i] === undefined ? 'Bot' : escape(nicks[i]!);
      return `<tr class="${i === me ? 'me' : ''}"><td>${place + 1}</td><td>${dot(colour(i))}${who}${i === me ? ' (Ty)' : ''}</td><td>${time}</td><td>${best}</td></tr>`;
    })
    .join('');
  const banner = after
    ? `<p><b style="font-size:40px">${scoreText(after)}</b><br>${TEAM_NAMES.join(' – ')}<br>${isOver(after) ? winner(after) : `Bieg ${after.heat} z ${HEATS}`}</p>`
    : '';
  return `<div class="card">
    ${banner}
    <h2>Wyniki biegu</h2>
    <table><tr><th></th><th>Zawodnik</th><th>Czas</th><th>Najlepsze okr.</th></tr>${rows}</table>
    <div class="row">
      <button class="main" data-command="go">${more && host ? 'Następny bieg' : 'Wróć do pokoju'} <span class="key">(Enter)</span></button>
      ${more && host ? '<button data-command="reset">Do pokoju <span class="key">(R)</span></button>' : ''}
      <button data-command="menu">Wyjdź z pokoju <span class="key">(Esc)</span></button>
    </div>
    <p>${more && host ? '' : host ? 'Kolejny bieg zaczniesz przyciskiem Start w pokoju.' : 'Gospodarz zaczyna kolejny bieg.'}</p></div>`;
}
