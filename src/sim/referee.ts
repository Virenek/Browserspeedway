/**
 * Automatyczny sędzia. Zna dokładny ruch każdego motocykla, więc winnego wskazuje z danych, a nie „na oko”:
 * kto najechał od tyłu, kto źle wyprzedzał albo kto zjechał w stronę rywala. Gdy różnica jest mała, winnego nie ma.
 * Przepisy: dodatki FIM do wyścigów torowych, art. 10.13–10.21. Progi są tu, a nie w konfiguracji,
 * bo nie zmieniają fizyki.
 */
import { isOut } from './bike';
import { hypot } from './dmath';
import type { Config } from './config';
import { inBend, inFirstBend } from './rules';
import { locate, trackLength } from './track';
import type { Bike, Contact, Fault, Incident, Out, Referee, State } from './types';

/** s, w których `lane` i `trail` doganiają motocykl: to jest „przed chwilą” w ocenie, kto co zrobił */
const MEMORY = 0.5;
/** s od kontaktu, w których upadek jest jego skutkiem */
const AFTERMATH = 1;
/** m: poniżej jechali jeden za drugim, powyżej obok siebie */
const SAME_LANE = 0.9;
/** m: o tyle więcej trzeba zjechać w stronę rywala, żeby wina była jasna */
export const CLEAR = 1;
/** to samo w pierwszym łuku: w tłoku po starcie sędziowie zwykle powtarzają bieg w czterech */
export const CLEAR_IN_FIRST_BEND = 2;
/** m wzdłuż toru: poniżej jadą obok siebie, powyżej przedni jest już przed tylnym */
const AHEAD = 1;
/** m odrobione od przed chwili: tyle musi zyskać jadący z tyłu, żeby to było wyprzedzanie */
const GAINED = 0.5;
/** m, o ile w łuku schodzi do środka i wychodzi na zewnątrz każdy, także jadąc sam; wyprzedzanemu się to nie liczy */
export const BEND_LINE = 2;
/** przedni wolniejszy niż ta część prędkości tylnego to przeszkoda (np. po uderzeniu w bandę), nie wina najeżdżającego */
const OBSTACLE = 0.6;

const speed = (b: Bike) => hypot(b.vx, b.vy);

/** Pamięć tego, gdzie każdy zawodnik jechał przed chwilą; woła symulacja w każdym kroku. */
export function remember(b: Bike, cfg: Config, dt: number) {
  const k = Math.min(1, dt / MEMORY);
  b.lane += (locate(cfg, b.x, b.y).offset - b.lane) * k;
  b.trail += (b.distance - b.trail) * k;
}

/** m, o ile `b` jest na torze przed `a` (a dla `trail`: był przed chwilą). Okrążenia się nie liczą: dublowany jedzie przed liderem, który go dogania. */
function lead(a: Bike, b: Bike, cfg: Config, at: 'distance' | 'trail' = 'distance') {
  const length = trackLength(cfg);
  const d = b[at] - a[at];
  return d - length * Math.round(d / length);
}

/** Czy `b` właśnie wyprzedza `a`: przed chwilą był za nim, a nie obok, i od tamtej pory go dogania. */
function passing(b: Bike, a: Bike, cfg: Config) {
  const before = lead(b, a, cfg, 'trail');
  return before > AHEAD && before - lead(b, a, cfg) > GAINED;
}

/** Kto zawinił kontakt: 0 = `a`, 1 = `b`, null = nie wiadomo. */
function blame(a: Bike, b: Bike, cfg: Config): { who: 0 | 1 | null; how: Fault | null } {
  const gap = lead(a, b, cfg);
  const [rear, front] = gap > 0 ? [a, b] : [b, a];
  const beside = Math.abs(gap) <= AHEAD;
  const guilty = (bike: Bike, how: Fault) => ({ who: bike === a ? (0 as const) : (1 as const), how });
  const nobody = { who: null, how: null };
  const passer = passing(rear, front, cfg) ? rear : passing(front, rear, cfg) ? front : null;
  const apart = front.lane - rear.lane;
  const sameLane = Math.abs(apart) < SAME_LANE;
  if (sameLane && !beside && passer !== front) return speed(front) < OBSTACLE * speed(rear) ? nobody : guilty(rear, 'rear');
  const now = { front: locate(cfg, front.x, front.y).offset, rear: locate(cfg, rear.x, rear.y).offset };
  // po dłuższym spychaniu tory jazdy się schodzą i strony widać już tylko po tym, gdzie motocykle są teraz
  const side = Math.sign(sameLane ? now.front - now.rear : apart);
  // o ile metrów każdy zmniejszył odstęp w bok
  const byFront = -side * (now.front - front.lane);
  const byRear = side * (now.rear - rear.lane);
  const crowd = inFirstBend(cfg, a) || inFirstBend(cfg, b);
  const clear = crowd ? CLEAR_IN_FIRST_BEND : CLEAR;
  if (passer) {
    // wyprzedzający odpowiada za to, że zjechał na rywala; wyprzedzany dopiero za to, co zjechał ponad zwykły tor jazdy
    const passed = passer === rear ? front : rear;
    const [byPasser, byPassed] = passer === rear ? [byRear, byFront] : [byFront, byRear];
    const excess = byPassed - byPasser - (inBend(cfg, passed) ? BEND_LINE : 0);
    if (excess >= clear) return guilty(passed, 'cut');
    const reckless = crowd ? byPasser - byPassed >= clear : byPasser >= clear && excess <= 0;
    return reckless && speed(passed) >= OBSTACLE * speed(passer) ? guilty(passer, 'pass') : nobody;
  }
  if (Math.abs(byFront - byRear) < clear) return nobody;
  if (byRear > byFront) return guilty(rear, 'side');
  return guilty(front, beside ? 'side' : 'cut');
}

/** Zapamiętuje kontakt, który mógł kogoś wytrącić z jazdy (`force`: prędkość zbliżania, m/s). Zwraca winnego. */
export function noteContact(bikes: Bike[], i: number, j: number, force: number, cfg: Config): number | null {
  const verdict = blame(bikes[i]!, bikes[j]!, cfg);
  let how = verdict.how;
  let fault = verdict.who === null ? null : verdict.who === 0 ? i : j;
  // popchnięty na kolejnego rywala nie odpowiada za to, że go trafił; powód też jest z tamtego kontaktu
  const pushed = fault === null ? null : bikes[fault]!;
  if (pushed && pushed.contactLeft > 0 && pushed.contact!.fault !== fault) ({ fault, how } = pushed.contact!);
  if (force <= cfg.collision.wobbleSpeed) return fault;
  for (const [k, by] of [[i, j], [j, i]] as const) {
    const b = bikes[k]!;
    if (b.contactLeft > 0 && b.contact!.force >= force) continue;
    b.contact = { by, fault, how, force } satisfies Contact;
    b.contactLeft = AFTERMATH;
  }
  return fault;
}

/** Po każdym kroku: nowe upadki dostają przyczynę, a sędzia, jeśli jest, decyduje. `down[i]`: czy zawodnik leżał wcześniej. */
export function review(state: State, down: boolean[], cfg: Config) {
  if (state.stop) return;
  const disputed: Incident[] = []; // z tego kroku, bez własnych błędów: te niczego nie zmieniają
  state.bikes.forEach((b, i) => {
    if (!b.fallen || down[i] || b.excluded) return;
    const contact = b.contactLeft > 0 ? b.contact : null;
    const cause = !contact || contact.fault === i ? 'own' : contact.fault === null ? 'unclear' : 'foul';
    const incident: Incident = {
      rider: i,
      cause,
      by: cause === 'foul' ? contact!.fault : (contact?.by ?? null),
      how: contact?.how ?? null,
    };
    state.incidents.push(incident);
    if (cause !== 'own') disputed.push(incident);
  });
  if (state.referee && disputed.length > 0) decide(state, state.referee, disputed, cfg);
}

/** Powtórka albo, gdy jest za późno lub nie ma dla kogo, zaliczone miejsce. */
function decide(state: State, referee: Referee, disputed: Incident[], cfg: Config) {
  // gdy w jednej chwili upadło kilku, faul rozstrzyga przed kontaktem bez winnego
  const incident = disputed.find((i) => i.cause === 'foul') ?? disputed[0]!;
  const guilty = incident.cause === 'foul' ? incident.by : null;
  const out = state.bikes.flatMap((b, i): Out[] => {
    if (i === guilty) return [{ bike: i, as: 'excluded' }];
    if (!isOut(b) || disputed.some((d) => d.rider === i)) return [];
    return [{ bike: i, as: b.absent && !b.fallen && !b.excluded ? 'gone' : b.fallen ? 'fallen' : 'excluded' }];
  });
  const riding = state.bikes.map((_, i) => i).filter((i) => !out.some((o) => o.bike === i));
  const lastLap = state.bikes.some((b) => b.lapTimes.length >= cfg.race.laps - 1);
  const worthwhile = riding.length > 1 && riding.some((i) => state.drivers[i] === null);
  if (!lastLap && worthwhile && (guilty !== null || referee.full)) {
    state.stop = { at: state.time, incident, rerun: { full: referee.full && guilty !== null, out } };
    return;
  }
  // wykluczenie działa także tuż po mecie i po zaliczeniu miejsca
  for (const d of disputed) if (d.cause === 'foul') Object.assign(state.bikes[d.by!]!, { excluded: true, finishTime: null, placed: null });
  const fallen = disputed.map((d) => state.bikes[d.rider]!).filter((b) => !b.excluded);
  // od pierwszego, bo miejsce następnych zależy od tych przed nimi
  for (const b of fallen.sort((a, z) => z.distance - a.distance)) b.placed = placeOf(state, b);
}

/** Miejsce (od 0), które leżący miał w chwili upadku: za jadącymi przed nim i za tymi, którym zaliczono wyższe. */
function placeOf(state: State, fallen: Bike) {
  const kept = state.bikes.flatMap((b) => (b.placed === null ? [] : [b.placed])).sort((a, z) => a - z);
  const ahead = state.bikes.filter((b) => !isOut(b) && (b.finishTime !== null || b.distance > fallen.distance)).length;
  return kept.reduce((place, taken) => (taken <= place ? place + 1 : place), ahead);
}

/** Zasady pierwszego podejścia: jadą wszyscy, a bieg bez jasnej winy można raz powtórzyć. */
export const firstRun = (): Referee => ({ full: true, out: [] });

/** Zasady następnego podejścia do tego samego biegu: po przerwaniu albo po falstarcie. */
export const rerunOf = (state: State): Referee => state.stop?.rerun ?? state.referee ?? firstRun();
