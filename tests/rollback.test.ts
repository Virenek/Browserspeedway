import { describe, expect, it } from 'vitest';
import { createRollback, MAX_AHEAD, type Packet } from '../src/online/rollback';
import { createState, DT, step } from '../src/sim/sim';
import type { Input } from '../src/sim/types';
import { raceConfig } from '../src/sim/version';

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

describe('upadek w pierwszym łuku online', () => {
  it('zatrzymuje obie strony na tym samym, potwierdzonym stanie, mimo opóźnienia', () => {
    const peers = [0, 1].map((me) => createRollback({ cfg, seed: SEED, options: OPTIONS, me, bendRerun: true }));
    const wires: { to: number; at: number; pkt: Packet }[] = [];
    for (let t = 0; t < 1500; t++) {
      peers.forEach((peer, me) => {
        while (wires.some((w) => w.to === me && w.at <= t)) peer.receive(wires.splice(wires.findIndex((w) => w.to === me && w.at <= t), 1)[0]!.pkt);
        // obaj jadą prosto, więc wpadają w bandę w pierwszym łuku
        peer.advance({ throttle: peer.state.phase === 'racing' ? 1 : 0, steer: 0 });
        const pkt = peer.outgoing(0);
        if (pkt) wires.push({ to: 1 - me, at: t + 15, pkt });
      });
    }
    for (const peer of peers) {
      expect(peer.broken()).toBe(true);
      expect(peer.confirmed()).toBe(true);
      expect(peer.state.phase).toBe('racing');
    }
    expect(JSON.stringify(peers[0]!.state.bikes)).toBe(JSON.stringify(peers[1]!.state.bikes));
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
