/** Wyścig online: łączy rollback z kanałem pokoju. Bez DOM; gra tylko woła `tick` w każdym kroku symulacji. */
import type { Config } from '../sim/config';
import type { Input } from '../sim/types';
import type { Lobby } from './lobby';
import { createRollback, type Packet } from './rollback';
import { seatsFor } from './room';
import { arrange, bikePositions, emptyMatch, fieldFor, isOver, type MatchScore } from './teams';

/** Gospodarz ogłasza bieg; sloty ludzi są w kolejności miejsc (gospodarz pierwszy), reszta pól to boty. */
export interface StartMsg {
  t: 'start';
  run: number;
  seed: number;
  track: number;
  level: number;
  /** wszystkie pola na starcie: ludzie i boty */
  max: number;
  slots: { id: string; nick: string }[];
  /** mecz drużynowy: wynik przed biegiem i pozycja w drużynach każdego motocykla */
  team?: { before: MatchScore; positions: number[] };
}

export function makeStart(lobby: Lobby, run: number, seed: number): StartMsg {
  const { members, settings } = lobby.state;
  const base = { t: 'start' as const, run, seed, track: settings.track, level: settings.level };
  if (settings.mode === 'mecz') {
    const seats = arrange(members, settings.seats);
    const positions = bikePositions(seats, lobby.state.me);
    const slots = positions.flatMap((p) => {
      const m = members.find((x) => x.id === seats[p]);
      return m ? [{ id: m.id, nick: m.nick }] : [];
    });
    const before = isOver(settings.match) ? emptyMatch() : settings.match;
    return { ...base, max: 4, slots, team: { before, positions } };
  }
  const { seats } = seatsFor(members, settings.max);
  const slots = seats.flatMap((s) => (s.kind === 'player' ? [{ id: s.id!, nick: s.nick }] : []));
  return { ...base, max: seats.length, slots };
}

export type Match = NonNullable<ReturnType<typeof createMatch>>;

/** null, gdy nas nie ma wśród graczy tego biegu (np. czekaliśmy na wolne pole). */
export function createMatch(lobby: Lobby, msg: StartMsg, cfg: Config) {
  const me = msg.slots.findIndex((s) => s.id === lobby.state.me);
  if (me < 0) return null;
  const session = createRollback({
    cfg,
    seed: msg.seed,
    options: msg.team
      ? {
          players: msg.slots.length,
          riders: msg.team.positions.map((p) => ({ field: fieldFor(msg.team!.before.heat, p) })),
          lineup: msg.seed,
        }
      : { players: msg.slots.length, opponents: msg.max - 1, lineup: msg.seed },
    me,
    bendRerun: true,
  });
  const off = lobby.onMessage((m) => {
    if (!m || m.run !== msg.run) return;
    if (m.t === 'in') session.receive(m as Packet);
    else if (m.t === 'drop') session.drop(m.p, m.from);
  });
  const hostId = msg.slots[0]!.id;
  const isHost = hostId === lobby.state.me;
  const dropped = new Set<number>();

  return {
    msg,
    me,
    isHost,
    session,
    /** Jeden krok symulacji z wejściem lokalnego gracza; wysyła paczkę, jeśli jest co. Zwraca false, gdy czekamy. */
    tick(local: Input) {
      const moved = session.advance(local);
      const pkt = session.outgoing(msg.run);
      if (pkt) lobby.send({ t: 'in', ...pkt });
      return moved;
    },
    /**
     * Kto jeszcze jest w pokoju. Gospodarz ogłasza, że gracz wypadł (od kroku, który sam ma ustalony);
     * wszyscy stosują to samo. Brak gospodarza kończy bieg.
     */
    watch(): 'hostGone' | null {
      const present = new Set(lobby.state.members.map((m) => m.id));
      if (!present.has(hostId)) return 'hostGone';
      if (isHost)
        msg.slots.forEach((s, p) => {
          if (p === 0 || present.has(s.id) || dropped.has(p)) return;
          dropped.add(p);
          const from = session.knownOf(p);
          lobby.send({ t: 'drop', run: msg.run, p, from });
          session.drop(p, from);
        });
      return null;
    },
    stop: off,
  };
}
