/** Wyścig online: łączy rollback z kanałem pokoju. Bez DOM; gra tylko woła `tick` w każdym kroku symulacji. */
import type { Config } from '../sim/config';
import type { Input, Out, Referee, State } from '../sim/types';
import type { Lobby } from './lobby';
import { firstRun, rerunOf } from '../sim/referee';
import { DT } from '../sim/sim';
import { SIM_VERSION } from '../sim/version';
import { createRollback, MAX_AHEAD, type Packet } from './rollback';
import { seatsFor } from './room';
import { arrange, bikePositions, emptyMatch, fieldFor, isOver, type MatchScore } from './teams';

/** Po tylu krokach milczenia gracz, na którego wszyscy czekają, wypada z biegu (np. uśpiony telefon). */
const STALL = Math.round(5 / DT);

/** Gospodarz ogłasza bieg; sloty ludzi są w kolejności miejsc (gospodarz pierwszy), reszta pól to boty. */
export interface StartMsg {
  t: 'start';
  /** wersja symulacji gospodarza; karty sprzed numerów wersji jej nie podają */
  sim?: number;
  run: number;
  seed: number;
  track: number;
  level: number;
  /** wszystkie pola na starcie: ludzie i boty */
  max: number;
  slots: { id: string; nick: string }[];
  /** mecz drużynowy: wynik przed biegiem i pozycja w drużynach każdego motocykla */
  team?: { before: MatchScore; positions: number[] };
  /** powtórka biegu: ziarno pól z pierwszego podejścia i kto w niej nie jedzie */
  lineup?: number;
  referee?: Referee;
}

export function makeStart(lobby: Lobby, run: number, seed: number): StartMsg {
  const { members, settings } = lobby.state;
  const base = { t: 'start' as const, sim: SIM_VERSION, run, seed, track: settings.track, level: settings.level };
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

/**
 * Powtórka po przerwaniu albo falstarcie: te same pola i miejsca, bez wykluczonych. Oni zostają w biegu jako widzowie.
 * Kto w międzyczasie wyszedł z pokoju, nie stoi pod taśmą.
 */
export function makeRerun(lobby: Lobby, prev: StartMsg, state: State, run: number, seed: number): StartMsg {
  const { full, out } = rerunOf(state);
  const present = new Set(lobby.state.members.map((m) => m.id));
  const gone = prev.slots.flatMap((s, bike): Out[] =>
    present.has(s.id) || out.some((o) => o.bike === bike) ? [] : [{ bike, as: 'gone' }],
  );
  return { ...prev, run, seed, lineup: prev.lineup ?? prev.seed, referee: { full, out: [...out, ...gone] } };
}

export type Match = NonNullable<ReturnType<typeof createMatch>>;

/** Czy jedziemy w tym biegu: mamy w nim pole (a nie czekamy na wolne) i liczymy go tak samo jak gospodarz. */
export const ridesIn = (msg: StartMsg, me: string) => msg.sim === SIM_VERSION && msg.slots.some((s) => s.id === me);

/** null, gdy to nie nasz bieg (`ridesIn`). */
export function createMatch(lobby: Lobby, msg: StartMsg, cfg: Config) {
  if (!ridesIn(msg, lobby.state.me)) return null;
  const me = msg.slots.findIndex((s) => s.id === lobby.state.me);
  const lineup = msg.lineup ?? msg.seed;
  const referee = msg.referee ?? firstRun();
  const session = createRollback({
    cfg,
    seed: msg.seed,
    options: msg.team
      ? {
          players: msg.slots.length,
          riders: msg.team.positions.map((p) => ({ field: fieldFor(msg.team!.before.heat, p) })),
          lineup,
          referee,
        }
      : { players: msg.slots.length, opponents: msg.max - 1, lineup, referee },
    me,
  });
  const dropped = new Map<number, number>(); // gracz -> krok, od którego jedzie bez gazu (u gospodarza)
  const silent: { known: number; steps: number }[] = [];
  let droppedMe = false;
  const announce = (p: number) => lobby.send({ t: 'drop', run: msg.run, p, from: dropped.get(p) });
  const off = lobby.onMessage((m) => {
    if (!m || m.run !== msg.run) return;
    if (m.t === 'in') {
      // kto nie usłyszał, że wypadł, dowiaduje się przy następnej paczce
      if (dropped.has(m.p)) announce(m.p);
      else session.receive(m as Packet);
    } else if (m.t === 'drop') {
      if (m.p === me) droppedMe = true;
      else session.drop(m.p, m.from);
    }
  });
  const hostId = msg.slots[0]!.id;
  const isHost = hostId === lobby.state.me;

  /** Czy bieg stoi przez tego gracza i od dawna nic od niego nie przyszło. */
  const stalled = (p: number) => {
    if (session.concluded()) return false; // wynik jest, nikt już na nikogo nie czeka
    const known = session.knownOf(p);
    const blocking = session.settled() ? known < session.step : session.step - known >= MAX_AHEAD;
    const s = (silent[p] ??= { known, steps: 0 });
    s.steps = blocking && s.known === known ? s.steps + 1 : 0;
    s.known = known;
    return s.steps >= STALL;
  };

  return {
    msg,
    me,
    isHost,
    session,
    /** Jeden krok symulacji z wejściem lokalnego gracza; wysyła paczkę, jeśli jest co. Zwraca false, gdy czekamy. */
    tick(local: Input) {
      const moved = session.advance(local);
      const pkt = session.outgoing(msg.run);
      if (pkt && msg.slots.length > 1) lobby.send({ t: 'in', ...pkt }); // z samymi botami nie ma do kogo
      return moved;
    },
    /**
     * Kto jeszcze jest w pokoju. Gospodarz ogłasza, że gracz wypadł (od kroku, który sam ma ustalony);
     * wszyscy stosują to samo. Brak gospodarza kończy bieg. 'dropped': to my wypadliśmy.
     */
    watch(): 'hostGone' | 'dropped' | null {
      if (droppedMe) return 'dropped';
      const present = new Set(lobby.state.members.map((m) => m.id));
      if (!present.has(hostId)) return 'hostGone';
      if (isHost)
        msg.slots.forEach((s, p) => {
          if (p === 0 || dropped.has(p) || (present.has(s.id) && !stalled(p))) return;
          const from = session.knownOf(p);
          dropped.set(p, from);
          announce(p);
          session.drop(p, from);
        });
      return null;
    },
    stop: off,
  };
}
