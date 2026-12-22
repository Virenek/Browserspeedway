/**
 * Bezwładny zawodnik po upadku: punkty w stawach połączone odcinkami (całkowanie Verleta).
 * Sama ozdoba, symulacja biegu o nim nie wie. Układ sceny: y w górę.
 */

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** Ściana: kierunek na zewnątrz i o ile punkt ją przekroczył; null, gdy jest po dobrej stronie. */
export type Wall = (p: Point, radius: number) => { nx: number; nz: number; over: number } | null;

export const JOINTS = [
  'pelvis', 'chest', 'head',
  'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR',
  'hipL', 'hipR', 'kneeL', 'kneeR', 'footL', 'footR',
] as const;
export type Joint = (typeof JOINTS)[number];
export type Pose = Record<Joint, Point>;

export const RADIUS: Record<Joint, number> = {
  pelvis: 0.14, chest: 0.15, head: 0.16,
  shoulderL: 0.11, shoulderR: 0.11, elbowL: 0.07, elbowR: 0.07, handL: 0.05, handR: 0.05,
  hipL: 0.12, hipR: 0.12, kneeL: 0.09, kneeR: 0.09, footL: 0.08, footR: 0.08,
};

// tułów jest sztywny, kończyny to po dwa odcinki
const BONES: [Joint, Joint][] = [
  ['pelvis', 'chest'], ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['hipL', 'hipR'],
  ['chest', 'shoulderL'], ['chest', 'shoulderR'], ['shoulderL', 'shoulderR'],
  ['chest', 'hipL'], ['chest', 'hipR'], ['pelvis', 'shoulderL'], ['pelvis', 'shoulderR'],
  ['shoulderL', 'hipL'], ['shoulderR', 'hipR'], ['shoulderL', 'hipR'], ['shoulderR', 'hipL'],
  ['chest', 'head'],
  ['shoulderL', 'elbowL'], ['elbowL', 'handL'], ['shoulderR', 'elbowR'], ['elbowR', 'handR'],
  ['hipL', 'kneeL'], ['kneeL', 'footL'], ['hipR', 'kneeR'], ['kneeR', 'footR'],
];

// żeby ciało nie składało się samo w siebie: najmniejszy odstęp [m]
const APART: [Joint, Joint, number][] = [
  ['shoulderL', 'handL', 0.28], ['shoulderR', 'handR', 0.28], ['hipL', 'footL', 0.42], ['hipR', 'footR', 0.42],
  ['chest', 'kneeL', 0.38], ['chest', 'kneeR', 0.38], ['kneeL', 'kneeR', 0.2], ['footL', 'footR', 0.2],
  ['head', 'shoulderL', 0.22], ['head', 'shoulderR', 0.22], ['head', 'pelvis', 0.5],
  ['elbowL', 'hipR', 0.2], ['elbowR', 'hipL', 0.2], ['handL', 'pelvis', 0.2], ['handR', 'pelvis', 0.2],
];

// zakresy ruchu jako składowe kierunku uda i ramienia w układzie tułowia
interface Range {
  back: number; // najmniej w przód (ujemne = tyle w tył)
  up: number; // najwięcej w górę
  in: number; // najmniej na zewnątrz (ujemne = tyle do środka)
  out: number;
}
const HIP: Range = { back: -0.3, up: 0.35, in: -0.15, out: 0.42 };
const SHOULDER: Range = { back: -0.45, up: 0.85, in: -0.25, out: 0.95 };
const NECK = 0.78; // cosinus największego zgięcia szyi
interface Body {
  up: Point;
  right: Point;
  front: Point;
}

const STEP = 1 / 120;
const GRAVITY = 9.81;
const FRICTION = 11; // m/s², hamowanie punktu leżącego na torze
const BOUNCE = 0.2; // tylko od ziemi
const RUB = 0.9;
const RECOIL = 0.6; // m/s, najwięcej, z jaką ciało odsuwa się od bandy

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const sub = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Point, b: Point) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
function add(p: Point, d: Point, k: number) {
  p.x += d.x * k;
  p.y += d.y * k;
  p.z += d.z * k;
}
function unit(a: Point) {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

export function createRagdoll(start: Pose, velocity: (joint: Joint) => Point, wall?: Wall) {
  const pos = {} as Pose;
  const prev = {} as Pose;
  for (const j of JOINTS) {
    pos[j] = { ...start[j] };
    const v = velocity(j);
    prev[j] = { x: start[j].x - v.x * STEP, y: start[j].y - v.y * STEP, z: start[j].z - v.z * STEP };
  }
  const length = (a: Joint, b: Joint) => Math.hypot(...Object.values(sub(start[a], start[b])) as [number, number, number]);
  const bones = BONES.map(([a, b]) => [a, b, length(a, b)] as const);
  // poza startowa może mieć coś bliżej niż limit; wtedy limitem jest ona sama
  const apart = APART.map(([a, b, min]) => [a, b, Math.min(min, length(a, b))] as const);
  let spare = 0;
  let fence: { nx: number; nz: number } | undefined; // gdzie ciało ostatnio dotknęło bandy

  /** Odsuwa lub przyciąga parę punktów do odległości `want`. */
  function keep(a: Joint, b: Joint, want: number, onlyPush: boolean) {
    const d = sub(pos[b], pos[a]);
    const l = Math.hypot(d.x, d.y, d.z) || 1e-6;
    if (onlyPush && l >= want) return;
    const k = (l - want) / l / 2;
    add(pos[a], d, k);
    add(pos[b], d, -k);
  }

  /** Obraca odcinek root→child w stronę `dir`; `end` to dalsza część kończyny, która idzie za nim. */
  function swing(root: Joint, child: Joint, dir: Point, end?: Joint) {
    const delta = sub(pos[child], pos[root]);
    const l = Math.hypot(delta.x, delta.y, delta.z);
    const d = unit(dir);
    const move = { x: d.x * l - delta.x, y: d.y * l - delta.y, z: d.z * l - delta.z };
    // przesunięcia sumują się do zera: staw poprawia pozę, ale nie popycha całego ciała
    const k = end ? 0.2 : 0.3;
    add(pos[child], move, k);
    if (end) add(pos[end], move, k);
    add(pos[root], move, end ? -2 * k : -k);
  }

  /** Kierunek złożony z trzech osi. */
  const mix = (a: Point, x: number, b: Point, y: number, c: Point, z: number) => ({
    x: a.x * x + b.x * y + c.x * z,
    y: a.y * x + b.y * y + c.y * z,
    z: a.z * x + b.z * y + c.z * z,
  });

  /** Biodro i bark: jak daleko w tył, w górę i w bok może odejść udo albo ramię. */
  function cone(root: Joint, middle: Joint, end: Joint, body: Body, side: number, range: Range) {
    const d = unit(sub(pos[middle], pos[root]));
    const front = dot(d, body.front);
    const up = dot(d, body.up);
    const out = dot(d, body.right) * side;
    const f = Math.max(front, range.back);
    const u = Math.min(up, range.up);
    const o = clamp(out, range.in, range.out);
    if (f === front && u === up && o === out) return;
    swing(root, middle, mix(body.front, f, body.up, u, body.right, o * side), end);
  }

  /**
   * Kolano i łokieć to zawiasy: drugi odcinek zgina się tylko w jedną stronę (`way` = +1 w stronę
   * `flex`, −1 od niej) i prawie nie ucieka na boki.
   */
  function hinge(root: Joint, middle: Joint, end: Joint, flex: Point, way: number, sideways: number) {
    const along = unit(sub(pos[middle], pos[root]));
    const bent = unit(mix(flex, 1, along, -dot(flex, along), along, 0));
    const axis = cross(along, bent);
    const d = unit(sub(pos[end], pos[middle]));
    const a = dot(d, along);
    const b = dot(d, bent) * way;
    const c = dot(d, axis);
    const nb = Math.max(b, 0.06);
    const nc = clamp(c, -sideways, sideways);
    if (nb === b && nc === c) return;
    swing(middle, end, mix(along, a, bent, nb * way, axis, nc));
  }

  /** Osie tułowia i z nich zakresy ruchu w stawach. */
  function joints() {
    const up = unit(sub(pos.chest, pos.pelvis));
    const across = mix(sub(pos.hipR, pos.hipL), 1, sub(pos.shoulderR, pos.shoulderL), 1, up, 0);
    const right = unit(mix(across, 1, up, -dot(across, up), up, 0));
    const body = { up, right, front: cross(up, right) };

    const neck = unit(sub(pos.head, pos.chest));
    const straight = dot(neck, up);
    if (straight < NECK) {
      const aside = unit(mix(neck, 1, up, -straight, up, 0));
      swing('chest', 'head', mix(up, NECK, aside, Math.sqrt(1 - NECK * NECK), up, 0));
    }
    for (const [s, side] of [['L', -1], ['R', 1]] as const) {
      cone(`hip${s}`, `knee${s}`, `foot${s}`, body, side, HIP);
      cone(`shoulder${s}`, `elbow${s}`, `hand${s}`, body, side, SHOULDER);
      // rzepka patrzy w przód uda, łokieć zgina się ku przodowi
      const thigh = unit(sub(pos[`knee${s}`], pos[`hip${s}`]));
      hinge(`hip${s}`, `knee${s}`, `foot${s}`, cross(right, thigh), -1, 0.12);
      const arm = unit(sub(pos[`elbow${s}`], pos[`shoulder${s}`]));
      const flex = mix(cross(right, arm), 1, body.front, Math.abs(dot(arm, right)), up, 0);
      hinge(`shoulder${s}`, `elbow${s}`, `hand${s}`, flex, 1, 0.45);
    }
  }

  /** Średnia prędkość pozioma całego ciała, w metrach na krok. */
  function drift() {
    let x = 0;
    let z = 0;
    for (const j of JOINTS) {
      x += (pos[j].x - prev[j].x) / JOINTS.length;
      z += (pos[j].z - prev[j].z) / JOINTS.length;
    }
    return { x, z, speed: Math.hypot(x, z) };
  }

  function tick() {
    const was = drift();
    for (const j of JOINTS) {
      const p = pos[j];
      const v = sub(p, prev[j]);
      prev[j] = { ...p };
      add(p, v, 0.998);
      p.y -= GRAVITY * STEP * STEP;
    }
    for (let i = 0; i < 8; i++) {
      for (const [a, b, l] of bones) keep(a, b, l, false);
      for (const [a, b, min] of apart) keep(a, b, min, true);
      joints();
      for (const j of JOINTS) if (pos[j].y < RADIUS[j]) pos[j].y = RADIUS[j];
    }
    for (const j of JOINTS) {
      const p = pos[j];
      const v = sub(p, prev[j]);
      if (p.y <= RADIUS[j] + 1e-4) {
        const speed = Math.hypot(v.x, v.z);
        const slower = speed > 0 ? Math.max(0, speed - FRICTION * STEP * STEP) / speed : 0;
        const fall = -v.y / STEP;
        v.x *= slower;
        v.z *= slower;
        v.y = fall > 1.5 ? fall * BOUNCE * STEP : 0;
        prev[j] = sub(p, v);
      }
      const hit = wall?.(p, RADIUS[j]);
      if (!hit) continue;
      fence = hit;
      p.x -= hit.nx * hit.over;
      p.z -= hit.nz * hit.over;
      const out = v.x * hit.nx + v.z * hit.nz;
      // banda jest miękka: pochłania ruch w swoją stronę i trochę hamuje ślizg wzdłuż
      if (out > 0) {
        v.x = (v.x - out * hit.nx) * RUB;
        v.z = (v.z - out * hit.nz) * RUB;
      }
      prev[j] = sub(p, v);
    }
    // w poziomie nic ciała nie napędza, więc każdy przyrost to błąd korekt: zabieramy go
    const after = drift();
    if (after.speed > was.speed) {
      const excess = 1 - was.speed / after.speed;
      shift(after.x * excess, after.z * excess);
    }
    if (!fence) return;
    // banda nie odrzuca: sztywne ciało nie może od niej nabierać prędkości, także koziołkując
    const { nx, nz } = fence;
    const out = drift();
    const away = out.x * nx + out.z * nz;
    const least = Math.min(was.x * nx + was.z * nz, -RECOIL * STEP);
    if (away < least) shift((away - least) * nx, (away - least) * nz);
  }

  /** Zmienia prędkość całego ciała o (−x, −z) na krok. */
  function shift(x: number, z: number) {
    for (const j of JOINTS) {
      prev[j].x += x;
      prev[j].z += z;
    }
  }

  return {
    points: pos,
    step(dt: number) {
      spare = Math.min(spare + dt, 0.1);
      for (; spare >= STEP; spare -= STEP) tick();
    },
  };
}

export type Ragdoll = ReturnType<typeof createRagdoll>;
