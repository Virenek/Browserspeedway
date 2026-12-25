/**
 * Rollback na deterministycznej symulacji: każdy gracz liczy cały bieg u siebie, sieć niesie tylko wejścia.
 * Wejścia rywali są przewidywane (ostatnie znane); gdy dojdzie inne, cofamy się do tamtego kroku i liczymy od nowa.
 * Bez sieci, bez DOM: czas to tylko numer kroku symulacji.
 */
import type { Config } from '../sim/config';
import { isOut } from '../sim/bike';
import { createState, isHalted, step, type Options } from '../sim/sim';
import type { Input, State } from '../sim/types';

/** [krok, gaz, skręt]: od tego kroku obowiązuje nowa wartość. */
export type Change = [number, number, number];

/** Wejścia jednego gracza: wszystko przed `upTo` jest ustalone, zmiany od ostatniej paczki w `ch`. */
export interface Packet {
  run: number;
  p: number;
  upTo: number;
  ch: Change[];
  /** o ile kroków nadawca wyprzedza to, co dostał od najwolniejszego (do wyrównania zegarów) */
  lead?: number;
}

const IDLE: Input = { throttle: 0, steer: 0 };
/**
 * Co ile kroków wysyłamy paczkę, gdy nic się nie zmieniło (żeby rywal wiedział, że jesteśmy). Zmiana sterowania
 * idzie od razu, więc rzadszy sygnał nie opóźnia obrazu, a przekaźnik ma dzienny limit wiadomości.
 */
export const HEARTBEAT = 16;
/** O ile kroków wolno wyprzedzić najwolniejszego gracza; dalej czekamy (to też wyrównuje zegary). */
export const MAX_AHEAD = 68;
/**
 * Różnica wyprzedzeń, od której kto jest z przodu, zwalnia: opuszcza co ósmy krok. Nie mniej niż HEARTBEAT,
 * bo o tyle wyprzedzenie waha się samo między paczkami.
 */
const DRIFT = HEARTBEAT;
const SKIP_EVERY = 8;
/** Ile kroków wstecz trzymamy migawki ponad to, co ustalone (zapas na różnice w rozstrzyganiu odpadnięcia gracza). */
const KEEP = 150;
/** Ile kroków wstecz powtarzamy zmiany w każdej paczce. */
const WINDOW = 180;

export interface RollbackOptions {
  cfg: Config;
  seed: number;
  /** `players` = ilu ludzi; reszta to boty */
  options: Options;
  me: number;
  maxAhead?: number;
}

export function createRollback({ cfg, seed, options, me, maxAhead = MAX_AHEAD }: RollbackOptions) {
  const humans = options.players ?? 1;
  const state = createState(cfg, seed, options);
  let current = state;
  let ending: State | null = null; // reszta biegu samych botów, liczona obok
  let checked = 0; // przed tym krokiem na pewno jechał jeszcze jakiś człowiek
  const snaps = new Map<number, State>(); // stan tuż przed krokiem s
  const used = new Map<number, Input[]>(); // wejścia ludzi, którymi policzono krok s
  const changes: Change[][] = Array.from({ length: humans }, () => []);
  const known = Array<number>(humans).fill(0); // wejścia przed known[p] są ustalone
  const dropped = Array<boolean>(humans).fill(false);
  let sentChanges = 0;
  let sentAt = -HEARTBEAT;
  const leads = Array<number | undefined>(humans).fill(undefined); // wyprzedzenie zgłoszone przez innych
  let ticks = 0;
  let rolledBack = 0; // kroki policzone ponownie (do statystyk)

  const last = (p: number): Input => {
    const c = changes[p]![changes[p]!.length - 1];
    return c ? { throttle: c[1], steer: c[2] } : IDLE;
  };
  /** Ustalone dla s < known[p]; dalej to samo wejście (przewidywanie = ostatnie znane). */
  const inputAt = (p: number, s: number): Input => {
    const list = changes[p]!;
    for (let i = list.length - 1; i >= 0; i--) if (list[i]![0] <= s) return { throttle: list[i]![1], steer: list[i]![2] };
    return IDLE;
  };
  const inputsAt = (s: number) => Array.from({ length: humans }, (_, p) => inputAt(p, s));
  /** Symulacja stoi: meta, falstart albo bieg przerwany przez sędziego. */
  const stopped = () => current.phase === 'finished' || isHalted(current);
  const concluded = () => ending?.phase === 'finished';
  /** Człowiek już nie jedzie: skończył, odpadł albo wyszedł z pokoju. */
  const idle = (s: State, p: number) =>
    isOut(s.bikes[p]!) || s.bikes[p]!.finishTime !== null || (dropped[p]! && changes[p]![changes[p]!.length - 1]![0] <= s.step);
  const minKnown = () => Math.min(...known);
  const minOthers = () => Math.min(...known.filter((_, p) => p !== me), Infinity);

  const lead = () => current.step - minOthers();
  /** Opóźnienie łącza daje obu to samo wyprzedzenie; nadwyżka znaczy, że nasz zegar uciekł. */
  const tooFarAhead = () => {
    const theirs = Math.min(...leads.filter((l, p): l is number => l !== undefined && p !== me && !dropped[p]));
    return Number.isFinite(theirs) && lead() - theirs > DRIFT;
  };

  const prune = () => {
    const horizon = Math.min(minKnown(), current.step) - KEEP;
    for (const s of snaps.keys()) if (s < horizon) (snaps.delete(s), used.delete(s));
  };

  const resimulate = (from: number) => {
    const target = current.step;
    if (!snaps.has(from)) return;
    current = structuredClone(snaps.get(from)!);
    while (current.step < target) {
      const s = current.step;
      const ins = inputsAt(s);
      used.set(s, ins);
      snaps.set(s, structuredClone(current));
      step(current, ins, cfg);
      rolledBack++;
      // falstart i przerwany bieg zatrzymują symulację: nie dobijemy do dawnego celu
      if (stopped()) break;
    }
    for (const s of [...snaps.keys()]) if (s >= current.step) (snaps.delete(s), used.delete(s));
  };

  /** Najwcześniejszy krok, który policzono inaczej, niż wynika z wejść; Infinity, gdy zgodne. */
  const firstMismatch = (from: number) => {
    for (let s = Math.max(from, 0); s < current.step; s++) {
      const u = used.get(s);
      if (!u) continue;
      for (let p = 0; p < humans; p++) {
        const a = u[p]!;
        const b = inputAt(p, s);
        if (a.throttle !== b.throttle || a.steer !== b.steer) return s;
      }
    }
    return Infinity;
  };

  const api = {
    get state() {
      return current;
    },
    get step() {
      return current.step;
    },
    /** Kroki policzone ponownie od początku (rollback). */
    get resimulated() {
      return rolledBack;
    },
    /** Czy wolno policzyć kolejny krok: bieg trwa i nie uciekliśmy za daleko do przodu. */
    canAdvance() {
      if (stopped()) return false;
      return concluded() || current.step - minOthers() < maxAhead;
    },
    /** Czekamy na rywala, bo jesteśmy za daleko do przodu. */
    waiting() {
      return !stopped() && !concluded() && current.step - minOthers() >= maxAhead;
    },
    /** Jeden krok z wejściem lokalnego gracza. Zwraca false, gdy trzeba poczekać. */
    advance(local: Input) {
      if (!api.canAdvance()) return false;
      if (++ticks % SKIP_EVERY === 0 && tooFarAhead()) return false;
      const s = current.step;
      const before = last(me);
      if (changes[me]!.length === 0 ? local.throttle !== 0 || local.steer !== 0 : before.throttle !== local.throttle || before.steer !== local.steer)
        changes[me]!.push([s, local.throttle, local.steer]);
      known[me] = s + 1;
      const ins = inputsAt(s);
      used.set(s, ins);
      snaps.set(s, structuredClone(current));
      step(current, ins, cfg);
      prune();
      return true;
    },
    /** Paczka od innego gracza. Zwraca, ile kroków trzeba było policzyć od nowa. */
    receive(pkt: Packet) {
      const p = pkt.p;
      if (p === me || p < 0 || p >= humans || dropped[p]) return 0;
      leads[p] = pkt.lead;
      const list = changes[p]!;
      const prevKnown = known[p]!;
      for (const c of pkt.ch) if (list.length === 0 ? c[0] >= 0 : c[0] > list[list.length - 1]![0]) list.push(c);
      known[p] = Math.max(known[p]!, pkt.upTo);
      const s0 = firstMismatch(prevKnown);
      if (s0 === Infinity) return 0;
      const before = rolledBack;
      resimulate(s0);
      return rolledBack - before;
    },
    /** Gracz wypadł: od kroku `from` jego motocykl dostaje zerowe wejście (ustala gospodarz, tak samo dla wszystkich). */
    drop(p: number, from: number) {
      if (p === me || p < 0 || p >= humans || dropped[p]) return;
      dropped[p] = true;
      const list = changes[p]!;
      while (list.length && list[list.length - 1]![0] >= from) list.pop();
      list.push([from, 0, 0]);
      known[p] = Infinity;
      const s0 = firstMismatch(from);
      if (s0 !== Infinity) resimulate(s0);
      if (from < checked) {
        checked = from;
        ending = null;
      }
    },
    /** Ile kroków ma ustalonych gracz (do wyliczenia, od którego kroku ogłosić jego odpadnięcie). */
    knownOf: (p: number) => known[p]!,
    /** Paczka do wysłania albo null, gdy nic nowego. */
    outgoing(run: number): Packet | null {
      const mine = changes[me]!;
      const fresh = mine.length > sentChanges;
      if (!fresh && known[me]! - sentAt < HEARTBEAT && !(known[me]! > sentAt && api.settled())) return null;
      sentChanges = mine.length;
      sentAt = known[me]!;
      // zmiany z ostatnich WINDOW kroków (plus ta, która obowiązywała na ich początku): zgubiona paczka sama się łata
      let from = mine.findIndex((c) => c[0] >= known[me]! - WINDOW);
      from = from < 0 ? mine.length - 1 : Math.max(0, from - 1);
      const ahead = Number.isFinite(minOthers()) ? lead() : undefined;
      return { run, p: me, upTo: known[me]!, ch: mine.slice(Math.max(0, from)), lead: ahead };
    },
    /** Zatrzymaliśmy się: trzeba jeszcze raz powiedzieć, dokąd mamy wejścia. */
    settled: stopped,
    /**
     * Żaden człowiek już nie jedzie, więc wejścia nic nie zmienią: dolicza resztę biegu na boku, po `steps` kroków
     * na wywołanie, żeby nie zaciąć obrazu. Liczy od pierwszego ustalonego stanu bez ludzi, więc u każdego gracza
     * wychodzi to samo, niezależnie od chwili.
     */
    conclude(steps: number) {
      for (; !ending && checked < Math.min(minKnown(), current.step); checked++) {
        const s = snaps.get(checked);
        if (s?.phase !== 'racing' || s.stop || !changes.every((_, p) => idle(s, p))) continue;
        ending = structuredClone(s);
        // motocykl tego, kto wyszedł, może stanąć na torze i nigdy nie skończyć: w doliczanej reszcie już go nie ma
        ending.bikes.forEach((b, p) => (b.absent ||= p < humans && !isOut(b) && b.finishTime === null));
      }
      for (let i = 0; ending && i < steps && ending.phase !== 'finished'; i++) step(ending, [], cfg);
    },
    /** Wynik doliczony na boku; bieg na ekranie jeszcze trwa. */
    concluded,
    /** Stan, z którego bierze się wynik biegu. */
    get result() {
      return concluded() ? ending! : current;
    },
    /** Wynik jest pewny: wszyscy mają ustalone wejścia do końca naszej symulacji albo nikt z ludzi już nie jedzie. */
    confirmed: () => concluded() || (!ending && stopped() && minKnown() >= current.step),
  };
  return api;
}

export type Rollback = ReturnType<typeof createRollback>;
