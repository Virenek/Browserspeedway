import { describe, expect, it } from 'vitest';
import { createRollback, MAX_AHEAD, type Packet, type Rollback } from '../src/online/rollback';
import { rerunOf } from '../src/sim/referee';
import { createState, DT, standings, step, type Options } from '../src/sim/sim';
import type { Input, State } from '../src/sim/types';
import { raceConfig } from '../src/sim/version';
import { foul, put, spread, wreck } from './riding';

const cfg = raceConfig('classic', 1);
const SEED = 5;
const OPTIONS = { players: 2, lineup: SEED };

/** Skryptowany „człowiek”: rusza po taśmie, skręca według własnego rytmu. */
const script = (p: number, s: number, started: boolean): Input => ({
  throttle: started ? 1 : 0,
  steer: started ? [-1, 0, 1, 0][Math.floor((s + p * 37) / (45 + p * 11)) % 4]! : 0,
});

interface Wire {
  to: number;
  at: number;
  pkt: Packet;
}

/** Dwie sesje połączone łączem z opóźnieniem (w krokach) i jitterem; zwraca obie oraz zapis wejść. */
function play(latency: number, jitter: number, steps: number) {
  const peers = [0, 1].map((me) => createRollback({ cfg, seed: SEED, options: OPTIONS, me }));
  const wires: Wire[] = [];
  const log: Input[][] = [[], []];
  let rnd = 7;
  const noise = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * jitter;
  let lastAt = [0, 0];
  for (let t = 0; t < steps; t++) {
    peers.forEach((peer, me) => {
      for (let i = wires.length - 1; i >= 0; i--) {
        const w = wires[i]!;
        if (w.to === me && w.at <= t) (peer.receive(w.pkt), wires.splice(i, 1));
      }
    });
    peers.forEach((peer, me) => {
      const input = script(me, peer.step, peer.state.phase === 'racing');
      if (peer.advance(input)) log[me]![peer.step - 1] = input;
      const pkt = peer.outgoing(0);
      if (pkt) {
        const at = Math.max(t + latency + Math.round(noise()), lastAt[me]!); // kolejność jak w TCP
        lastAt[me] = at;
        wires.push({ to: 1 - me, at, pkt });
      }
    });
  }
  // dosyłamy to, co jeszcze leci
  for (let t = steps; t < steps + latency * 3 + 20; t++) {
    peers.forEach((peer, me) => {
      for (let i = wires.length - 1; i >= 0; i--) {
        const w = wires[i]!;
        if (w.to === me && w.at <= t) (peer.receive(w.pkt), wires.splice(i, 1));
      }
    });
  }
  return { peers, log };
}

/** Ta sama symulacja z wejściami wydanymi dokładnie w swoich krokach. */
function reference(log: Input[][], steps: number) {
  const st = createState(cfg, SEED, OPTIONS);
  const idle: Input = { throttle: 0, steer: 0 };
  const last = [idle, idle];
  for (let s = 0; s < steps; s++) {
    [0, 1].forEach((p) => (last[p] = log[p]![s] ?? last[p]!));
    step(st, [last[0]!, last[1]!], cfg);
  }
  return st;
}

describe('rollback', () => {
  it('po dosłaniu wejść obie strony mają stan identyczny z wzorcem, mimo opóźnienia', () => {
    const { peers, log } = play(15, 6, 1500);
    const steps = Math.min(peers[0]!.step, peers[1]!.step);
    expect(steps).toBeGreaterThan(1000);
    const ref = reference(log, peers[0]!.step);
    expect(JSON.stringify(peers[0]!.state.bikes)).toBe(JSON.stringify(ref.bikes));
    expect(peers[0]!.step).toBe(peers[1]!.step);
    expect(JSON.stringify(peers[1]!.state.bikes)).toBe(JSON.stringify(ref.bikes));
  });

  it('rollback faktycznie się zdarza przy opóźnieniu, a bez opóźnienia nie', () => {
    const lagged = play(15, 6, 1500).peers;
    expect(lagged[0]!.resimulated + lagged[1]!.resimulated).toBeGreaterThan(0);
    const close = play(1, 0, 1500).peers;
    expect(close[0]!.resimulated + close[1]!.resimulated).toBeLessThan(lagged[0]!.resimulated + lagged[1]!.resimulated);
  });

  it('czeka na rywala, który milczy, zamiast uciekać w nieskończoność', () => {
    const a = createRollback({ cfg, seed: SEED, options: OPTIONS, me: 0 });
    for (let i = 0; i < 500; i++) a.advance({ throttle: 0, steer: 0 });
    expect(a.step).toBe(MAX_AHEAD);
    expect(a.waiting()).toBe(true);
    a.receive({ run: 0, p: 1, upTo: 200, ch: [] });
    for (let i = 0; i < 500; i++) a.advance({ throttle: 0, steer: 0 });
    expect(a.step).toBe(200 + MAX_AHEAD);
  });

  it('gracz, który wypadł, dostaje zerowe wejście od ustalonego kroku, a inny krok daje inny wynik', () => {
    const tape = Math.ceil(createState(cfg, SEED, OPTIONS).tapeUpAt / DT);
    const run = () => {
      const a = createRollback({ cfg, seed: SEED, options: OPTIONS, me: 0 });
      a.receive({ run: 0, p: 1, upTo: tape + 300, ch: [[tape + 5, 1, 0]] });
      while (a.step < tape + 200) a.advance({ throttle: a.state.phase === 'racing' ? 1 : 0, steer: 0 });
      return a;
    };
    const a = run();
    const b = run();
    const full = run();
    a.drop(1, tape + 150);
    b.drop(1, tape + 50);
    expect(a.knownOf(1)).toBe(Infinity);
    const dist = (r: ReturnType<typeof run>) => r.state.bikes[1]!.distance;
    expect(dist(b)).toBeLessThan(dist(a));
    expect(dist(a)).toBeLessThan(dist(full));
  });

  it('wynik jest pewny dopiero, gdy rywal potwierdzi wejścia do końca', () => {
    const { peers } = play(10, 0, 9000);
    expect(peers[0]!.settled()).toBe(true);
    expect(peers[0]!.confirmed()).toBe(true);
    expect(peers[1]!.confirmed()).toBe(true);
    expect(peers[0]!.state.phase).toBe('finished');
  });
});

describe('sędzia online', () => {
  const REFEREE = { full: true, out: [] };
  /** Dwie sesje z tym samym ustawieniem na torze, połączone łączem z opóźnieniem. */
  const ride = (options: Options, setup: (s: State) => void, until: (peers: Rollback[]) => boolean) => {
    const peers = [0, 1].map((me) => createRollback({ cfg, seed: SEED, options, me }));
    for (const peer of peers) setup(spread(peer.state));
    const wires: { to: number; at: number; pkt: Packet }[] = [];
    for (let t = 0; t < 4000 && !until(peers); t++) {
      peers.forEach((peer, me) => {
        while (wires.some((w) => w.to === me && w.at <= t)) peer.receive(wires.splice(wires.findIndex((w) => w.to === me && w.at <= t), 1)[0]!.pkt);
        peer.advance({ throttle: 1, steer: 0 });
        peer.conclude(20);
        const pkt = peer.outgoing(0);
        if (pkt) wires.push({ to: 1 - me, at: t + 15, pkt });
      });
    }
    return peers;
  };

  it('zatrzymuje obie strony na tym samym, potwierdzonym stanie, mimo opóźnienia', () => {
    const peers = ride({ ...OPTIONS, referee: REFEREE }, foul, (p) => p.every((x) => x.confirmed()));
    for (const peer of peers) {
      expect(peer.confirmed()).toBe(true);
      expect(peer.state.phase).toBe('stopped');
      expect(rerunOf(peer.state).out).toEqual([{ bike: 1, as: 'excluded' }]);
    }
    expect(JSON.stringify(peers[0]!.state.bikes)).toBe(JSON.stringify(peers[1]!.state.bikes));
  });

  it('nie czeka na stojący motocykl gracza, który wyszedł; wynik nie zależy od tego, kiedy przyszła wiadomość', () => {
    const results = [40, 90].map((heard) => {
      const peer = createRollback({ cfg, seed: SEED, options: { ...OPTIONS, referee: REFEREE }, me: 0 });
      spread(peer.state);
      wreck(peer.state, 0, 0);
      put(peer.state, 1, { x: 30, offset: 11, v: 0 });
      peer.receive({ run: 0, p: 1, upTo: 35, ch: [] });
      for (let t = 0; t < 900 && !peer.concluded(); t++) {
        if (t === heard) peer.drop(1, 30);
        peer.advance({ throttle: 1, steer: 0 });
        peer.conclude(20);
      }
      expect(peer.concluded()).toBe(true);
      expect(peer.confirmed()).toBe(true);
      expect(peer.result.bikes[1]).toMatchObject({ fallen: false, finishTime: null });
      return peer.result.bikes.map((b) => b.finishTime);
    });
    expect(results[0]![2]).not.toBeNull();
    expect(results[0]).toEqual(results[1]);
  });

  it('gdy żaden człowiek już nie jedzie, wynik jest od razu i taki, jak po dojechaniu botów', () => {
    const crash = (s: State) => (wreck(s, 0, 0), wreck(s, 1, 30));
    const peers = ride({ ...OPTIONS, referee: REFEREE }, crash, (p) => p.every((x) => x.confirmed()));
    const full = spread(createState(cfg, SEED, { ...OPTIONS, referee: REFEREE }));
    crash(full);
    while (full.phase !== 'finished') step(full, [{ throttle: 1, steer: 0 }, { throttle: 1, steer: 0 }], cfg);
    for (const peer of peers) {
      expect(peer.confirmed()).toBe(true);
      expect(peer.step).toBeLessThan(full.step / 2); // na ekranie bieg jeszcze trwa
      expect(peer.result.phase).toBe('finished');
      expect(peer.result.bikes.map((b) => b.finishTime)).toEqual(full.bikes.map((b) => b.finishTime));
      expect(standings(peer.result)).toEqual(standings(full));
    }
  });
});

describe('wyrównywanie zegarów', () => {
  it('kto uciekł do przodu, zwalnia, aż obaj zgadują tyle samo', () => {
    const peers = [0, 1].map((me) => createRollback({ cfg, seed: SEED, options: OPTIONS, me }));
    const wires: { to: number; at: number; pkt: Packet }[] = [];
    for (let t = 0; t < 1200; t++) {
      peers.forEach((peer, me) => {
        for (let i = 0; i < wires.length; ) if (wires[i]!.to === me && wires[i]!.at <= t) peer.receive(wires.splice(i, 1)[0]!.pkt); else i++;
        if (me === 1 && t < 120) return; // drugi rusza sekundę później (ładowanie toru)
        peer.advance({ throttle: 0, steer: 0 });
        const pkt = peer.outgoing(0);
        if (pkt) wires.push({ to: 1 - me, at: t + 12, pkt });
      });
    }
    expect(Math.abs(peers[0]!.step - peers[1]!.step)).toBeLessThanOrEqual(10);
  });
});
