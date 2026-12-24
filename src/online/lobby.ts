/** Lobby na własnym przekaźniku (`relay/worker.ts`): pokój, czat i paczki biegu. Bez logowania. */
import { RELAY } from './config';
import { connect } from './link';
import { makeCode, type Member, type PublicRoom, type Settings } from './room';
import { arrange, emptyMatch, isLocked, move } from './teams';
import { LIST, MESSAGE, type Meta } from './wire';

export interface LobbyState {
  code: string;
  me: string;
  members: Member[];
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
}

const SYNC_TIMEOUT = 4000; // ms
/** Tyle czekamy, aż po zerwaniu wrócą też inni: restart przekaźnika rozłącza wszystkich naraz. */
const REGROUP = 1500; // ms
const DEFAULTS: Settings = { track: 0, level: 1, max: 4, public: false, mode: 'bieg', seats: [], match: emptyMatch() };
const OFFLINE = 'Brak połączenia z serwerem.';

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
  const state: LobbyState = { code, me: me.id, members: [], settings: settingsOf(me), closed: false };
  let own = me;
  let gone: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    // własne dane są świeższe niż echo z serwera, a zanim ono przyjdzie, i tak już tu jesteśmy
    const list = [...channel.metas.filter((m) => m.id !== own.id), own];
    state.members = list.map(({ id, nick, joinedAt, host }) => ({ id, nick, joinedAt, host }));
    const host = list.find((m) => m.host);
    if (host) {
      clearTimeout(gone);
      gone = undefined;
      state.closed = false;
      state.settings = settingsOf(host);
      if (own.host) seatNewcomers();
    } else if (gone === undefined) {
      // gospodarz mógł tylko zgubić zasięg: czekamy, czy wróci
      gone = setTimeout(() => {
        gone = undefined;
        if (!channel.metas.some((m) => m.host)) shut();
      }, 3000);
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
    listeners.forEach((f) => f(m));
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
    leave() {
      clearTimeout(gone);
      channel.leave();
    },
  };
}

export async function createRoom(nick: string, onChange: () => void): Promise<Lobby> {
  const id = crypto.randomUUID();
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
  const id = crypto.randomUUID();
  const channel = await open(code, id);
  const fail = (message: string): never => {
    channel.leave();
    throw new Error(message);
  };
  const host = channel.metas.find((m) => m.host);
  if (!host) return fail('Nie ma pokoju o takim kodzie.');
  if (channel.metas.length >= host.max) return fail('Pokój jest pełny.');
  return build(channel, code, { ...settingsOf(host), id, nick, joinedAt: Date.now(), host: false }, onChange);
}

/** Lista publicznych pokoi z wolnymi miejscami; zwracana funkcja kończy nasłuch. */
export function listPublic(onChange: (rooms: PublicRoom[]) => void) {
  return connect(`${RELAY}/lista`, { frame: (text) => onChange(JSON.parse(text.slice(1))) }).close;
}
