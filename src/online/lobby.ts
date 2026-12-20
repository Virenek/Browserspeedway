/** Lobby na Supabase Realtime (Presence). Działa na publicznym kluczu, bez logowania. */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { client } from '../account/account';
import { makeCode, type Member, type PublicRoom, type Settings } from './room';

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
const DEFAULTS: Settings = { track: 0, level: 1, max: 4, public: false };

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
      state.settings = { track: host.track, level: host.level, max: host.max, public: host.public };
      if (own.host) advertise();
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
  const advert = { channel: null as RealtimeChannel | null, last: '', closed: false };
  /** Gospodarz publicznego pokoju ogłasza się na wspólnym kanale; prywatny znika z listy. */
  const advertise = () => {
    if (advert.closed) return;
    const info: PublicRoom | null =
      own.host && own.public && state.members.length < own.max
        ? { code, host: own.nick, track: own.track, level: own.level, max: own.max, taken: state.members.length }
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
  hooks.message = (m) => listeners.forEach((f) => f(m));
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
    configure(patch) {
      if (!own.host) return;
      own = { ...own, ...patch };
      void channel.track(own);
    },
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
  const me: Meta = { id, nick, joinedAt: Date.now(), host: false, track: host.track, level: host.level, max: host.max, public: host.public };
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
