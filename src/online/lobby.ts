/** Lobby na własnym przekaźniku (`relay/worker.ts`): pokój, czat i paczki biegu. Bez logowania. */
import { SIM_VERSION } from '../sim/version';
import { RELAY } from './config';
import { connect } from './link';
import { makeCode, playerId, simOf, splitByVersion, whoUpdates } from './room';
import type { Member, PublicRoom, Settings, Update } from './room';
import { arrange, emptyMatch, isLocked, move } from './teams';
import { LIST, MESSAGE, type Meta } from './wire';

export interface LobbyState {
  code: string;
  me: string;
  /** jadą razem: gospodarz i wszyscy z jego wersją symulacji */
  members: Member[];
  /** są w pokoju, ale mają inną wersję, więc nie dostają pól */
  others: Member[];
  update: Update;
  settings: Settings;
  /** gospodarz wyszedł albo nie ma łączności: pokój jest martwy */
  closed: boolean;
}

export interface Lobby {
  readonly state: LobbyState;
  /** Wiadomość do pozostałych graczy w pokoju (nie wraca do nadawcy). */
  send(message: unknown): void;
  /** Odbiór wiadomości od innych graczy; zwraca funkcję odpinającą. */
  onMessage(listener: (message: any) => void): () => void;
  /** tylko gospodarz */
  configure(patch: Partial<Settings>): void;
  leave(): void;
  /** Wychodzi na czas odświeżenia strony; z wynikiem wraca `returnToRoom`. */
  pause(): Comeback;
}

/** Co zapamiętać na czas odświeżenia strony, żeby wrócić do pokoju. */
export interface Comeback {
  code: string;
  nick: string;
  /** gospodarz otwiera pokój od nowa pod tym samym kodem, więc niesie też ustawienia */
  host?: { id: string; settings: Settings };
}

/** Gospodarz pokoju ma nowszą wersję gry: najpierw trzeba odświeżyć stronę. */
export class Outdated extends Error {
  constructor() {
    super('Wyszła nowa wersja gry.');
  }
}

const SYNC_TIMEOUT = 4000; // ms
/** Tyle czekamy, aż po zerwaniu wrócą też inni: restart przekaźnika rozłącza wszystkich naraz. */
const REGROUP = 1500; // ms
/** Tyle czekamy na gospodarza, który zgubił zasięg, a tyle na takiego, który odświeża stronę. */
const HOST_LOST = 3000; // ms
const HOST_RELOADS = 20_000; // ms
const DEFAULTS: Settings = { track: 0, level: 1, max: 4, public: false, mode: 'bieg', seats: [], match: emptyMatch() };
const OFFLINE = 'Brak połączenia z serwerem.';

const newId = () => playerId(crypto.randomUUID(), SIM_VERSION);
/** Karta sprzed numerów wersji nie zna komunikatu o nowej wersji, ale czat pokaże. */
const tellOld = (id: string, what: string) => ({ t: 'chat', old: true, id, text: `Wyszła nowa wersja gry. ${what}` });

const settingsOf = ({ track, level, max, public: open, mode, seats, match }: Meta): Settings => ({
  track, level, max, public: open, mode, seats, match,
});

/** Połączenie z pokojem: kto w nim jest i wiadomości. */
interface Channel {
  metas: Meta[];
  /** przedstawia nas albo zmienia nasze dane; po zerwaniu połączenia powtarza je samo */
  track(meta: Meta): void;
  send(message: unknown): void;
  onList(): void;
  onMessage(message: unknown): void;
  /** łączność nie wróci */
  onLost(): void;
  leave(): void;
}

/** Łączy się z pokojem o tym kodzie (nie musi istnieć) i czeka na pierwszą listę obecnych. */
async function open(code: string, id: string): Promise<Channel> {
  let own: Meta | null = null;
  let quietUntil = 0;
  let regroup: ReturnType<typeof setTimeout> | undefined;
  let synced = () => {};
  let failed = (_: Error) => {};
  const first = new Promise<void>((resolve, reject) => ((synced = resolve), (failed = reject)));
  const link = connect(`${RELAY}/pokoj/${code}?id=${id}&klucz=${crypto.randomUUID()}`, {
    open(again) {
      if (!again) return;
      quietUntil = Date.now() + REGROUP;
      clearTimeout(regroup);
      regroup = setTimeout(() => channel.onList(), REGROUP);
      if (own) channel.track(own);
    },
    frame(text) {
      let body;
      try {
        body = JSON.parse(text.slice(1));
      } catch {
        return; // treści wiadomości przekaźnik nie sprawdza
      }
      if (text[0] === MESSAGE) return channel.onMessage(body);
      channel.metas = body;
      synced();
      if (Date.now() >= quietUntil) channel.onList();
    },
    lost() {
      failed(new Error(OFFLINE));
      channel.onLost();
    },
  });
  const channel: Channel = {
    metas: [],
    track(meta) {
      own = meta;
      link.send(LIST + JSON.stringify(meta));
    },
    send: (message) => link.send(MESSAGE + JSON.stringify(message)),
    onList() {},
    onMessage() {},
    onLost() {},
    leave() {
      clearTimeout(regroup);
      link.close();
    },
  };
  const timer = setTimeout(() => failed(new Error(OFFLINE)), SYNC_TIMEOUT);
  try {
    await first;
  } catch (e) {
    channel.leave();
    throw e;
  } finally {
    clearTimeout(timer);
  }
  return channel;
}

function build(channel: Channel, code: string, me: Meta, onChange: () => void): Lobby {
  const state: LobbyState = {
    code, me: me.id, members: [], others: [], update: null, settings: settingsOf(me), closed: false,
  };
  let own = me;
  let gone: ReturnType<typeof setTimeout> | undefined;
  let patience = HOST_LOST;
  const told = new Set<string>();
  const refresh = () => {
    // własne dane są świeższe niż echo z serwera, a zanim ono przyjdzie, i tak już tu jesteśmy
    const list = [...channel.metas.filter((m) => m.id !== own.id), own];
    const all = list.map(({ id, nick, joinedAt, host }) => ({ id, nick, joinedAt, host }));
    Object.assign(state, splitByVersion(all, SIM_VERSION));
    state.update = whoUpdates(all, own.id);
    const host = list.find((m) => m.host);
    if (host) {
      clearTimeout(gone);
      gone = undefined;
      patience = HOST_LOST;
      state.closed = false;
      state.settings = settingsOf(host);
      if (own.host) {
        seatNewcomers();
        warnOld();
      }
    } else if (gone === undefined) {
      // gospodarz mógł tylko zgubić zasięg: czekamy, czy wróci
      gone = setTimeout(() => {
        gone = undefined;
        if (!channel.metas.some((m) => m.host)) shut();
      }, patience);
    }
    onChange();
  };
  const shut = () => {
    state.closed = true;
    onChange();
  };
  /** Gospodarz zapisuje, kto gdzie siedzi, żeby wyjście jednego nie przesuwało pozostałych. */
  const seatNewcomers = () => {
    const seats = arrange(state.members, state.settings.seats);
    if (JSON.stringify(seats) !== JSON.stringify(state.settings.seats)) configure({ seats });
  };
  const warnOld = () => {
    const fresh = state.others.filter((m) => !simOf(m.id) && !told.has(m.id));
    fresh.forEach((m) => told.add(m.id));
    if (fresh.length) channel.send(tellOld(own.id, `Odśwież stronę i wejdź jeszcze raz kodem ${code}.`));
  };
  const configure = (patch: Partial<Settings>) => {
    if (!own.host) return;
    own = { ...own, ...patch };
    state.settings = settingsOf(own); // od razu: następny bieg może ruszyć przed echem z serwera
    channel.track(own);
  };
  const listeners = new Set<(m: any) => void>();
  channel.onList = refresh;
  channel.onLost = shut;
  channel.onMessage = (m: any) => {
    // gość prosi o przejście na wolne pole; o składach decyduje gospodarz
    if (own.host && m?.t === 'move' && !isLocked(state.settings.match)) {
      configure({ seats: move(state.settings.seats, m.id, m.to) });
      onChange();
    }
    if (m?.t === 'back') patience = HOST_RELOADS;
    listeners.forEach((f) => f(m));
  };
  const leave = () => {
    clearTimeout(gone);
    channel.leave();
  };
  channel.track(me);
  refresh();
  return {
    state,
    send: channel.send,
    onMessage(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    configure,
    leave,
    pause() {
      if (own.host) channel.send({ t: 'back' });
      leave();
      return { code, nick: own.nick, host: own.host ? { id: own.id, settings: state.settings } : undefined };
    },
  };
}

export async function createRoom(nick: string, onChange: () => void): Promise<Lobby> {
  const id = newId();
  const me: Meta = { id, nick, joinedAt: Date.now(), host: true, ...DEFAULTS };
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode();
    const channel = await open(code, id);
    if (!channel.metas.length) return build(channel, code, me, onChange);
    channel.leave(); // kod zajęty, losuj od nowa
  }
  throw new Error('Nie udało się wylosować wolnego kodu. Spróbuj jeszcze raz.');
}

export async function joinRoom(code: string, nick: string, onChange: () => void): Promise<Lobby> {
  const id = newId();
  const channel = await open(code, id);
  const fail = (error: Error): never => {
    channel.leave();
    throw error;
  };
  const host = channel.metas.find((m) => m.host);
  if (!host) return fail(new Error('Nie ma pokoju o takim kodzie.'));
  if (simOf(host.id) > SIM_VERSION) return fail(new Outdated());
  // kto ma inną wersję niż gospodarz, nie zajmuje pola
  if (splitByVersion(channel.metas, SIM_VERSION).members.length >= host.max) return fail(new Error('Pokój jest pełny.'));
  const lobby = build(channel, code, { ...settingsOf(host), id, nick, joinedAt: Date.now(), host: false }, onChange);
  if (simOf(host.id)) return lobby; // gospodarz ma naszą wersję albo starszą; ten drugi zobaczy komunikat, żeby odświeżyć grę
  // jego gra nie zna numerów wersji: dałaby nam pole i czekała na nas w biegu, a po odświeżeniu nie wróci do pokoju
  lobby.send(tellOld(id, 'Odśwież stronę i utwórz pokój od nowa.'));
  lobby.leave();
  throw new Error('Gospodarz ma starszą wersję gry. Niech odświeży stronę i utworzy pokój od nowa.');
}

/** Powrót po odświeżeniu strony (`Lobby.pause`). Goście, którzy zostali w pokoju, czekają w nim na gospodarza. */
export async function returnToRoom({ code, nick, host: was }: Comeback, onChange: () => void): Promise<Lobby> {
  if (!was) return joinRoom(code, nick, onChange);
  const id = newId();
  const channel = await open(code, id);
  if (channel.metas.some((m) => m.host)) {
    channel.leave();
    throw new Error('Nie udało się wrócić do pokoju. Utwórz nowy.');
  }
  const seats = was.settings.seats.map((s) => (s === was.id ? id : s));
  return build(channel, code, { ...DEFAULTS, ...was.settings, seats, id, nick, joinedAt: Date.now(), host: true }, onChange);
}

/** Lista publicznych pokoi z wolnymi miejscami (przekaźnik liczy też graczy z inną wersją gry); zwracana funkcja kończy nasłuch. */
export function listPublic(onChange: (rooms: PublicRoom[]) => void) {
  return connect(`${RELAY}/lista`, { frame: (text) => onChange(JSON.parse(text.slice(1))) }).close;
}
