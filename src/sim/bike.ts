import { atan, atan2, cos, hypot, sin } from './dmath';
import type { Config } from './config';
import { clamp, rad, wrapAngle } from './math';
import { getGrip, locate } from './track';
import type { Bike, Input } from './types';

const G = 9.81;

export function createBike(x: number, y: number, heading: number): Bike {
  return {
    x, y, vx: 0, vy: 0, heading, yawRate: 0, front: 0, turn: 0, held: 0, tilt: 0,
    throttle: 0, slip: 0, lean: 0, overSlip: 0, fallen: false, grip: 1, wobble: 0, shake: 0, hitFence: false, scrape: 0, gasOff: 0, pushed: 0, excluded: false,
    lane: 0, trail: 0, absent: false, placed: null, contact: null, contactLeft: 0,
    nextGate: 1, lapTimes: [], finishTime: null, distance: 0,
  };
}

/** Poza biegiem: leży, został wykluczony albo nie jedzie w powtórce. */
export const isOut = (b: Bike) => b.fallen || b.excluded || b.absent;

/** Czy oba koła są za białą linią. */
export function insideLine(b: Bike, cfg: Config): boolean {
  const { lineWidth, wheelBase } = cfg.rules;
  const dx = cos(b.heading) * wheelBase;
  const dy = sin(b.heading) * wheelBase;
  return (
    locate(cfg, b.x + dx, b.y + dy).offset < -lineWidth &&
    locate(cfg, b.x - dx, b.y - dy).offset < -lineWidth
  );
}

/** Zachwianie: oś odchyla się od kierunku jazdy, więc uślizg trzeba wyprowadzić. */
export function shake(b: Bike, force: number, slow: number, cfg: Config) {
  b.wobble = cfg.collision.wobbleTime;
  b.shake = force;
  b.heading = wrapAngle(b.heading - Math.sign(b.slip || 1) * cfg.collision.wobbleKick * force);
  b.vx *= 1 - slow * force;
  b.vy *= 1 - slow * force;
}

export const speedOf = (b: Bike) => hypot(b.vx, b.vy);

/**
 * Skręt pogłębia się, dopóki strzałka jest trzymana: rusza łagodnie, zaraz nabiera
 * siły, a im głębiej, tym wolniej.
 * Po puszczeniu wygasa płynnie, więc każdy rytm stukania trzyma własny kąt. Strzałka
 * w przeciwną stronę prostuje najszybciej i przechodzi w skręt.
 */
function updateTurn(b: Bike, input: Input, cfg: Config, dt: number) {
  const dir = -Math.sign(input.steer);
  const t = cfg.turn;
  if (b.turn * dir > 0 || (b.turn === 0 && dir !== 0)) {
    // samo stuknięcie jest delikatne, a trzymanie szybko nabiera siły
    b.held += dt;
    const press = t.tap + (1 - t.tap) * Math.min(1, b.held / t.tapTime);
    const room = (dir > 0 ? t.softDepth : t.maxRight) - Math.abs(b.turn);
    const rate = room > 0 ? t.inRate * (room + t.reserve) : t.slowRate;
    b.turn = clamp(b.turn + dir * rate * press * Math.abs(input.steer) * dt, -t.maxRight, 1);
  } else {
    b.held = 0;
    const back = (dir === 0 ? Math.max(t.outMin, t.outRate * Math.abs(b.turn)) : t.counterRate) * dt;
    b.turn = Math.abs(b.turn) <= back ? 0 : b.turn - Math.sign(b.turn) * back;
  }
}

export function stepBike(b: Bike, input: Input, cfg: Config, dt: number) {
  if (b.fallen) {
    slide(b, cfg, dt);
    return;
  }
  b.wobble = Math.max(0, b.wobble - dt);
  b.scrape = Math.max(0, b.scrape - dt);
  b.gasOff = Math.max(0, b.gasOff - dt);
  b.pushed = Math.max(0, b.pushed - dt);
  b.contactLeft = Math.max(0, b.contactLeft - dt);
  updateTurn(b, input, cfg, dt);
  if (b.hitFence && b.wobble > 0) {
    // po uderzeniu w bandę prędkość spada przez cały czas zachwiania, tym mocniej, im silniejsze
    const keep = 1 - (cfg.fence.hitSlow * b.shake * dt) / cfg.collision.wobbleTime;
    b.vx *= keep;
    b.vy *= keep;
  }
  // bez zamkniętego gazu silnik od razu nadrabiał otarcie o bandę i motocykl po nim przyspieszał
  if (b.gasOff > 0) b.throttle -= b.throttle * Math.min(1, (4 * dt) / cfg.engine.lag);
  else b.throttle += (clamp(input.throttle, 0, 1) - b.throttle) * Math.min(1, dt / cfg.engine.lag);

  let v = speedOf(b);
  let course = v > 0.01 ? atan2(b.vy, b.vx) : b.heading;
  const slip = wrapAngle(course - b.heading);
  const grip = cfg.tyre.mu * b.grip * getGrip(b.x, b.y) * G;

  let drive =
    b.throttle * Math.min(cfg.engine.maxAccel, cfg.engine.powerPerMass / Math.max(v, 1));
  const w = cfg.wheels;
  // motocykl kładzie się za skrętem: drobne zmiany tłumi jego ciężar, za dużą idzie szybko
  const behind = b.turn - b.tilt;
  b.tilt += behind * Math.min(1, (w.tiltRate + w.tiltBoost * behind * behind) * dt);

  // gaz przenosi ciężar na tył, więc przednie koło trzyma wtedy słabiej
  const base = w.frontArm + w.rearArm;
  const onFront = clamp((w.rearArm - (w.height * drive * cos(slip)) / G) / base, 0.12, 0.5);

  // tył: napęd i siła boczna razem nie mogą przekroczyć jego przyczepności; obrót zarzuca nim na zewnątrz
  const rearGrip = grip * (1 - onFront);
  const rearSlip = v > cfg.handling.lowSpeed ? atan2(v * sin(slip) - b.yawRate * w.rearArm, v * cos(slip)) : slip;
  let side = rearGrip * clamp(-rearSlip / rad(cfg.tyre.peakSlipDeg), -1, 1);
  const demand = hypot(drive, side);
  if (demand > rearGrip) {
    drive *= rearGrip / demand;
    side *= rearGrip / demand;
  }

  // przód: toczy się prawie wzdłuż jazdy, a siłę boczną daje odchylenie o `bars` do środka łuku
  const frontGrip = grip * onFront;
  const bars = b.front * rad(w.frontPeakDeg);
  const pull = frontGrip * b.front;
  // położony motocykl skręca samym pochyleniem, na obu kołach naraz, więc go to nie obraca
  const lay = grip * (b.tilt > 0 ? w.camber : w.camberRight) * b.tilt;

  const loc = locate(cfg, b.x, b.y);
  let drag = cfg.drag.air * v * v + (v > 0.1 ? cfg.drag.rolling : 0);
  if (loc.offset < 0 && v > 3) drag += cfg.drag.infield;

  const along = drive * cos(slip) + cfg.tyre.scrub * (side * sin(slip) - pull * sin(bars)) - drag;
  const across = drive * sin(-slip) + side * cos(slip) + pull * cos(bars) + lay;

  v = Math.max(0, v + along * dt);

  const h = cfg.handling;
  if (v < h.lowSpeed) {
    // przy małej prędkości motocykl po prostu jedzie tam, gdzie patrzy
    b.yawRate = b.turn * h.lowSpeedYaw * Math.min(1, v / 2);
    b.front = 0;
    b.heading = wrapAngle(b.heading + b.yawRate * dt);
    course = b.heading + wrapAngle(course - b.heading) * Math.max(0, 1 - 8 * dt);
  } else {
    const courseRate = across / v;
    course += courseRate * dt;
    const targetSlip = -b.tilt * rad(b.tilt > 0 ? h.maxSlipDeg : h.rightSlipDeg);
    const targetYaw = courseRate + h.slipResponse * wrapAngle(slip - targetSlip);
    // zawodnik prowadzi złamanie kierownicą: szuka siły przodu, która da potrzebny obrót,
    // ale koło nie da więcej, niż ma przyczepności; resztę robi tył i bezwładność
    const arm = w.frontArm * cos(bars + slip);
    // w złożeniu napęd ciągnie obok środka ciężkości i sam obraca motocykl do środka łuku
    const rear = drive * w.drop * Math.max(0, b.tilt) - side * w.rearArm;
    const wanted = (w.inertia * h.yawResponse * (targetYaw - b.yawRate) - rear) / Math.max(0.2, arm);
    b.front += (clamp(wanted / Math.max(0.1, frontGrip), -1, 1) - b.front) * Math.min(1, w.hands * dt);
    b.yawRate += ((arm * pull + rear) / w.inertia) * dt;
    b.heading = wrapAngle(b.heading + b.yawRate * dt);
  }

  b.vx = cos(course) * v;
  b.vy = sin(course) * v;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.slip = v > 0.5 ? wrapAngle(course - b.heading) : 0;

  const leanTarget = v > h.lowSpeed ? atan(across / G) : 0;
  b.lean += (leanTarget - b.lean) * Math.min(1, 10 * dt);

  const tooMuch =
    v > h.lowSpeed &&
    (Math.abs(b.slip) > rad(cfg.fall.slipDeg) || Math.abs(b.lean) > rad(cfg.fall.leanDeg));
  b.overSlip = tooMuch ? b.overSlip + dt : 0;
  if (b.overSlip > cfg.fall.slipTime && b.finishTime === null) b.fallen = true;

  if (!b.excluded && b.finishTime === null && v > cfg.fall.grassSpeed && locate(cfg, b.x, b.y).offset < -cfg.fall.grassDepth) b.fallen = true;

  collideFence(b, cfg, dt);
}

function slide(b: Bike, cfg: Config, dt: number) {
  const v = speedOf(b);
  const next = Math.max(0, v - cfg.fall.slideDecel * dt);
  const k = v > 0 ? next / v : 0;
  b.vx *= k;
  b.vy *= k;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  if (next > 0) b.heading = wrapAngle(b.heading + Math.sign(b.turn || 1) * (next / 6) * dt);
  b.throttle = 0;
  collideFence(b, cfg, dt);
}

/** Banda: dotknięcie trze i na chwilę zamyka gaz, uderzenie chwieje i zabiera prędkość, mocne wywraca. */
function collideFence(b: Bike, cfg: Config, dt: number) {
  const loc = locate(cfg, b.x, b.y);
  const over = loc.offset + cfg.fence.radius - loc.width;
  if (over <= 0) return;
  b.x -= loc.nx * over;
  b.y -= loc.ny * over;
  const vn = b.vx * loc.nx + b.vy * loc.ny;
  if (vn <= 0) return;
  const { touchSpeed, scrapeDecel, restitution } = cfg.fence;
  const hard = vn > touchSpeed;
  if (vn > cfg.fall.fenceSpeed && b.finishTime === null) b.fallen = true;
  const before = atan2(b.vy, b.vx);
  const bounce = vn * (1 + (hard ? restitution : 0));
  b.vx -= bounce * loc.nx;
  b.vy -= bounce * loc.ny;
  // tarcie zależy od siły dociśnięcia, a nie od czasu, więc kosztuje także jednorazowe muśnięcie
  const kept = Math.max(0, 1 - (cfg.fence.friction * bounce) / Math.max(1, speedOf(b)));
  b.vx *= kept;
  b.vy *= kept;
  // obróć motocykl razem z kierunkiem jazdy, żeby samo otarcie nie dawało uślizgu
  if (speedOf(b) > 1) b.heading = wrapAngle(b.heading + wrapAngle(atan2(b.vy, b.vx) - before));
  // tylko na początku kontaktu: kto dalej jedzie przy bandzie, ma już gaz z powrotem
  if (b.scrape === 0) b.gasOff = cfg.fence.gasOff;
  b.scrape = 0.25;
  if (b.fallen) return;
  if (hard && (b.wobble === 0 || !b.hitFence)) {
    const force = clamp((vn - touchSpeed) / (cfg.fall.fenceSpeed - touchSpeed), 0, 1);
    b.hitFence = true;
    shake(b, Math.max(0.2, force), 0, cfg); // prędkość ucieka stopniowo, w stepBike
  } else {
    const v = speedOf(b);
    const k = v > 0 ? Math.max(0, v - scrapeDecel * dt) / v : 0;
    b.vx *= k;
    b.vy *= k;
  }
}
