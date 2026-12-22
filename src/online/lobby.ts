/** Lobby na Supabase Realtime (Presence). Działa na publicznym kluczu, bez logowania. */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { client } from '../account/account';
import { makeCode, type Member, type PublicRoom, type Settings } from './room';
import { arrange, emptyMatch, isLocked, move } from './teams';

export interface LobbyState {
  code: string;
  me: string;
  members: Member[];
  settings: Settings;
  /** gospodarz wyszedł: pokój jest martwy */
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

interface Meta extends Member, Settings {}

const PUBLIC_CHANNEL = 'zuzel:publiczne';
const SYNC_TIMEOUT = 4000; // ms
const DEFAULTS: Settings = { track: 0, level: 1, max: 4, public: false, mode: 'bieg', seats: [], match: emptyMatch() };

const settingsOf = (m: Meta): Settings => ({
  track: m.track, level: m.level, max: m.max, public: m.public,
  mode: m.mode ?? 'bieg', seats: m.seats ?? [], match: m.match ?? emptyMatch(),
});

/** Tworzy kanał o nazwie kodu i czeka na pierwszą synchronizację obecności. */
async function open(code: string, id: string) {
  /** Callbacków Presence nie wolno dodawać po subscribe, więc jeden stały odsyła do tego pola. */
  const hooks = { sync: () => {}, message: (_: unknown) => {} };
  const channel = (await client()).channel(`zuzel:${code}`, { config: { presence: { key: id } } });
  const synced = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Brak połączenia z serwerem.')), SYNC_TIMEOUT);
    channel.on('broadcast', { event: 'm' }, ({ payload }) => hooks.message(payload));
    channel.on('presence', { event: 'sync' }, () => {
      clearTimeout(timer);
      resolve();
      hooks.sync();
    });
    channel.subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        clearTimeout(timer);
        reject(new Error('Brak połączenia z serwerem.'));
      }
    });
  });
  return { channel, synced, hooks };
}

const metas = (channel: RealtimeChannel) =>
  Object.values(channel.presenceState<Meta>()).flatMap((list) => list.slice(0, 1));

function build(channel: RealtimeChannel, hooks: { sync(): void; message(m: unknown): void }, code: string, me: Meta, onChange: () => void): Lobby {
  const state: LobbyState = { code, me: me.id, members: [], settings: { ...DEFAULTS }, closed: false };
  let own = me;
  let gone: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    const list = metas(channel);
    state.members = list.map(({ id, nick, joinedAt, host }) => ({ id, nick, joinedAt, host }));
    const host = list.find((m) => m.host);
    if (host) {
      clearTimeout(gone);
      gone = undefined;
      state.closed = false;
      // własne ustawienia gospodarza są świeższe niż echo z serwera
      state.settings = settingsOf(own.host ? own : host);
      if (own.host) {
        seatNewcomers();
        advertise();
      }
    } else if (!own.host && gone === undefined) {
      // chwilowa pusta synchronizacja to jeszcze nie koniec pokoju: czekamy, czy gospodarz wróci
      gone = setTimeout(() => {
        gone = undefined;
        if (!metas(channel).some((m) => m.host)) {
          state.closed = true;
          onChange();
        }
      }, 3000);
    }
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
    void channel.track(own);
  };
  const advert = { channel: null as RealtimeChannel | null, last: '', closed: false };
  /** Gospodarz publicznego pokoju ogłasza się na wspólnym kanale; prywatny znika z listy. */
  const advertise = () => {
    if (advert.closed) return;
    const info: PublicRoom | null =
      own.host && own.public && state.members.length < own.max
        ? { code, host: own.nick, track: own.track, level: own.level, max: own.max, taken: state.members.length, mode: own.mode }
        : null;
    const key = JSON.stringify(info);
    if (key === advert.last) return;
    advert.last = key;
    void (async () => {
      if (!info) return void (await advert.channel?.untrack());
      if (!advert.channel) {
        const c = (await client()).channel(PUBLIC_CHANNEL, { config: { presence: { key: code } } });
        advert.channel = c;
        await new Promise<void>((resolve) => c.subscribe((s) => s === 'SUBSCRIBED' && resolve()));
      }
      if (advert.last === key && !advert.closed) await advert.channel.track(info);
    })();
  };
  hooks.sync = refresh;
  const listeners = new Set<(m: any) => void>();
  hooks.message = (m: any) => {
    // gość prosi o przejście na wolne pole; o składach decyduje gospodarz
    if (own.host && m?.t === 'move' && !isLocked(state.settings.match)) {
      configure({ seats: move(state.settings.seats, m.id, m.to) });
      onChange();
    }
    listeners.forEach((f) => f(m));
  };
  refresh();
  return {
    state,
    send(message) {
      void channel.send({ type: 'broadcast', event: 'm', payload: message });
    },
    onMessage(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    configure,
    leave() {
      clearTimeout(gone);
      advert.closed = true;
      void (async () => {
        await advert.channel?.untrack();
        await advert.channel?.unsubscribe();
      })();
      void channel.untrack();
      void channel.unsubscribe();
    },
  };
}

export async function createRoom(nick: string, onChange: () => void): Promise<Lobby> {
  const id = crypto.randomUUID();
  const me: Meta = { id, nick, joinedAt: Date.now(), host: true, ...DEFAULTS };
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode();
    const { channel, synced, hooks } = await open(code, id);
    try {
      await synced;
    } catch (e) {
      void channel.unsubscribe();
      throw e;
    }
    if (metas(channel).some((m) => m.host)) {
      void channel.unsubscribe(); // kod zajęty, losuj od nowa
      continue;
    }
    await channel.track(me);
    return build(channel, hooks, code, me, onChange);
  }
  throw new Error('Nie udało się wylosować wolnego kodu. Spróbuj jeszcze raz.');
}

export async function joinRoom(code: string, nick: string, onChange: () => void): Promise<Lobby> {
  const id = crypto.randomUUID();
  const { channel, synced, hooks } = await open(code, id);
  const fail = (message: string): never => {
    void channel.unsubscribe();
    throw new Error(message);
  };
  try {
    await synced;
  } catch (e) {
    return fail((e as Error).message);
  }
  const host = metas(channel).find((m) => m.host);
  if (!host) return fail('Nie ma pokoju o takim kodzie.');
  if (metas(channel).length >= host.max) return fail('Pokój jest pełny.');
  const me: Meta = { id, nick, joinedAt: Date.now(), host: false, ...settingsOf(host) };
  await channel.track(me);
  return build(channel, hooks, code, me, onChange);
}

/** Lista publicznych pokoi z wolnymi miejscami; `stop` kończy nasłuch. */
export async function listPublic(onChange: (rooms: PublicRoom[]) => void) {
  const channel = (await client()).channel(PUBLIC_CHANNEL);
  channel.on('presence', { event: 'sync' }, () => {
    const rooms = Object.values(channel.presenceState<PublicRoom>())
      .flatMap((list) => list.slice(0, 1))
      .filter((r) => r.taken < r.max);
    onChange(rooms);
  });
  channel.subscribe();
  return () => void channel.unsubscribe();
}
