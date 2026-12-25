import { atan2, cos, hypot, sin } from '../dmath';
import { insideLine, isOut, speedOf, stepBike } from '../bike';
import type { Config } from '../config';
import { clamp, rad, wrapAngle } from '../math';
import { nextRandom } from '../rng';
import { locate, trackHeading, trackLength, trackProgress } from '../track';
import type { Bike, Driver, Input, State, Traits } from '../types';

const square = (v: number) => v * v;
const PLAN_DT = 1 / 40;
const FIRST = 0.2; // s trwania pierwszego ruchu w planie
const ACTIONS = [0, -1, 1];
const GAS = [1, 0.5, 0];
const TROUBLE = -20; // koszt planu, powyżej którego warto rozważyć mniej gazu
const ALONGSIDE = 2.5; // m wzdłuż toru, w których rywal jedzie „obok”
const SIDE_ROOM = 2.8; // m w bok, na tyle wolno się do niego zbliżyć

export function createDriver(holder: { rng: number }, cfg: Config, traits?: Traits): Driver {
  const level = cfg.ai.levels[cfg.ai.level]!;
  const drawn = { lane: 2 + nextRandom(holder) * 5, aggression: nextRandom(holder), startSkill: nextRandom(holder) };
  const { lane, aggression, startSkill } = traits ?? drawn;
  return {
    lane,
    aggression,
    startSkill,
    reaction: level.reaction + (1 - startSkill) * 0.15 + nextRandom(holder) * 0.08,
    wander: 0,
    steer: 0,
    gas: 1,
    nextThink: 0,
  };
}

/** Gdzie chce teraz jechać: swoja linia albo obok wolniejszego rywala. */
function targetLane(state: State, i: number, d: Driver, cfg: Config): number {
  const me = state.bikes[i]!;
  let lane = d.lane + d.wander + cfg.ai.levels[cfg.ai.level]!.wide; // słabsi jadą szerzej, czyli dłużej
  for (const [j, other] of state.bikes.entries()) {
    if (j === i || isOut(other)) continue;
    const gap = other.distance - me.distance;
    if (gap <= 0 || gap > 6 + 8 * d.aggression || speedOf(other) > speedOf(me) + 0.5) continue;
    const theirs = locate(cfg, other.x, other.y).offset;
    if (Math.abs(theirs - lane) < 2.5) lane = theirs > 4.5 ? theirs - 3 : theirs + 3.5;
  }
  // nie zajeżdża drogi temu, kto jedzie obok: ze startu każdy najpierw trzyma swój pas
  const mine = locate(cfg, me.x, me.y).offset;
  let min = 1.5;
  let max = cfg.track.straightWidth - 2.5;
  for (const [j, other] of state.bikes.entries()) {
    if (j === i || isOut(other) || Math.abs(other.distance - me.distance) > ALONGSIDE) continue;
    const theirs = locate(cfg, other.x, other.y).offset;
    if (theirs < mine) min = Math.max(min, Math.min(mine, theirs + SIDE_ROOM));
    else max = Math.min(max, Math.max(mine, theirs - SIDE_ROOM));
  }
  return clamp(lane, min, Math.max(min, max));
}

/** Koszt planu: symuluje własny motocykl tą samą fizyką, którą jedzie naprawdę. */
function cost(
  state: State,
  i: number,
  first: number,
  second: number,
  lane: number,
  gas: number,
  d: Driver,
  cfg: Config,
): number {
  const level = cfg.ai.levels[cfg.ai.level]!;
  const bike: Bike = { ...state.bikes[i]! };
  // kierunek rywala nie zmienia się w trakcie planu, a sinusy są tu najdroższe
  const rivals = state.bikes
    .filter((o, j) => j !== i && !isOut(o) && o.finishTime === null)
    .map((o) => ({ o, c: cos(o.heading), s: sin(o.heading) }));
  const input: Input = { throttle: level.throttle * gas, steer: 0 };
  const steps = Math.round(cfg.ai.horizon / PLAN_DT);
  const safe = rad(level.safeSlipDeg);
  const room = 2.4 - d.aggression;
  let sum = 0;
  for (let k = 0; k < steps; k++) {
    const t = (k + 1) * PLAN_DT;
    input.steer = t <= FIRST ? first : second;
    stepBike(bike, input, cfg, PLAN_DT);
    if (bike.fallen || (bike.pushed === 0 && insideLine(bike, cfg))) return sum + 1e5 * (steps - k);
    const { offset, width } = locate(cfg, bike.x, bike.y);
    sum += (0.03 + 0.03 * level.wide) * square(offset - lane); // szeroko jadący pilnuje swojej linii
    if (offset < 1) sum += 8 * square(1 - offset);
    if (offset > width - 3) sum += 8 * square(offset - width + 3);
    if (bike.scrape > 0) sum += 25; // banda kosztuje prędkość i zaskakuje tych z tyłu
    const over = Math.abs(bike.slip) - safe;
    if (over > 0) sum += 300 * over * over;
    for (const { o, c, s } of rivals) {
      // motocykl jest podłużny: wzdłuż potrzeba więcej miejsca niż w bok
      const slow = o.scrape > 0 || o.wobble > 0 ? 1 - 0.25 * t : 1; // ten przy bandzie zwalnia
      const dx = bike.x - o.x - o.vx * slow * t;
      const dy = bike.y - o.y - o.vy * slow * t;
      const along = dx * c + dy * s;
      const across = dy * c - dx * s;
      const gap = hypot(along * 0.65, across);
      if (gap < room) sum += 12 * square(room - gap);
    }
  }
  // dokąd prowadzi koniec planu: kierunek wzdłuż toru i miejsce za chwilę
  if (speedOf(bike) > 3) {
    const error = wrapAngle(atan2(bike.vy, bike.vx) - trackHeading(cfg, bike.x, bike.y));
    sum += 40 * error * error;
    const ahead = locate(cfg, bike.x + bike.vx * 0.5, bike.y + bike.vy * 0.5);
    if (ahead.offset < 0.5) sum += 6 * square(0.5 - ahead.offset);
    if (ahead.offset > ahead.width - 2) sum += 6 * square(ahead.offset - ahead.width + 2);
  }
  const length = trackLength(cfg);
  let gained =
    trackProgress(cfg, bike.x, bike.y) - trackProgress(cfg, state.bikes[i]!.x, state.bikes[i]!.y);
  if (gained < -length / 2) gained += length;
  return sum - 2 * gained;
}

/** Ten sam interfejs co gracz: gaz i skręt. */
export function driverInput(state: State, i: number, cfg: Config): Input {
  const d = state.drivers[i]!;
  const me = state.bikes[i]!;
  const level = cfg.ai.levels[cfg.ai.level]!;
  const raceTime = state.time - state.tapeUpAt;
  if (state.phase !== 'racing' && state.phase !== 'finished') return { throttle: 0, steer: 0 };
  if (raceTime < d.reaction) return { throttle: 0, steer: 0 };

  if (state.time >= d.nextThink) {
    d.nextThink = state.time + level.interval;
    d.wander += (nextRandom(state) - 0.5) * 0.15 * level.laneNoise - d.wander * 0.02;
    if (nextRandom(state) >= level.mistake) {
      const lane = targetLane(state, i, d, cfg);
      let best = Infinity;
      let steer = d.steer;
      // najpierw pełny gaz; przymknięcie rozważa dopiero, gdy widzi kłopot
      for (const gas of GAS) {
        if (gas < 1 && best < TROUBLE) break;
        for (const first of ACTIONS) {
          for (const second of ACTIONS) {
            // lekka niechęć do zmiany decyzji, żeby nie szarpał kierownicą
            const c = cost(state, i, first, second, lane, gas, d, cfg) + (first === d.steer ? 0 : 0.5);
            if (c < best) {
              best = c;
              steer = first;
              d.gas = gas;
            }
          }
        }
      }
      d.steer = steer;
    }
  }
  return { throttle: level.throttle * d.gas, steer: me.finishTime === null ? d.steer : 0 };
}
