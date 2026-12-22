import { isOut, speedOf } from '../sim/bike';
import { clamp, wrapAngle } from '../sim/math';
import type { Bike, State } from '../sim/types';

/** Skąd słuchamy: pozycja i kierunek kamery we współrzędnych toru. */
export interface Listener {
  x: number;
  y: number;
  heading: number;
}

const FILES = ['engine', 'start-hold', 'start-go', 'horn-1', 'horn-2', 'horn-3', 'crowd'] as const;
type Name = (typeof FILES)[number];

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  fallen: boolean;
  /** silnik gracza, a nie rywala */
  own: boolean;
}

/**
 * Dźwięk tylko czyta stan symulacji. Silnik to jedna pętla z nagrania: obroty udaje
 * prędkość odtwarzania, a odległość i stronę rywali głośność i panorama.
 */
export function createAudio() {
  const volume = { silnik: 0.8, rywale: 0.8, publika: 0.5, trąbki: 0.5 };
  let muted = readMuted();
  let ctx: AudioContext | null = null;
  let master: GainNode;
  const buffers = {} as Record<Name, AudioBuffer>;
  let ready = false;

  const bus = {} as Record<keyof typeof volume, GainNode>;
  let voices: Voice[] = [];
  let hold: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  let phase: State['phase'] | null = null;
  let goAt = -100; // chwila startu w czasie audio
  let nextHorn = 0;
  let finished = false;
  let inHeat = false;
  let opening: AudioBufferSourceNode | null = null; // nagranie ruszania spod taśmy

  const listeners: (() => void)[] = [];
  const toggle = () => {
    muted = !muted;
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.02);
    try {
      localStorage.setItem('zuzel.mute', muted ? '1' : '0');
    } catch {
      // bez pamięci przeglądarki wyciszenie działa do odświeżenia
    }
    for (const listener of listeners) listener();
  };

  // przeglądarka pozwala grać dopiero po klawiszu albo kliknięciu
  const unlock = () => {
    if (ctx) {
      if (ctx.state === 'suspended' && !document.hidden) void ctx.resume();
      return;
    }
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 6;
    const soften = ctx.createBiquadFilter(); // ucina ostre góry z telefonu
    soften.type = 'lowpass';
    soften.frequency.value = 6500;
    master.connect(soften).connect(limiter).connect(ctx.destination);
    for (const key of Object.keys(volume) as (keyof typeof volume)[]) {
      bus[key] = ctx.createGain();
      bus[key].gain.value = 0; // poziomy ustawia update()
      bus[key].connect(master);
    }
    void load(ctx);
  };

  async function load(context: AudioContext) {
    await Promise.all(
      FILES.map(async (name) => {
        const res = await fetch(`${import.meta.env.BASE_URL}audio/${name}.wav`);
        if (!res.ok) throw new Error(`brak dźwięku ${name}`);
        buffers[name] = await context.decodeAudioData(await res.arrayBuffer());
      }),
    );
    const crowd = loop('crowd');
    crowd.connect(bus.publika);
    crowd.start();
    nextHorn = context.currentTime + 3;
    ready = true;
  }

  function loop(name: Name) {
    const source = ctx!.createBufferSource();
    source.buffer = buffers[name];
    source.loop = true;
    return source;
  }

  function horn(gain = 1) {
    const source = ctx!.createBufferSource();
    source.buffer = buffers[`horn-${1 + Math.floor(Math.random() * 3)}` as Name];
    source.playbackRate.value = 0.94 + Math.random() * 0.12; // różni kibice, różne trąbki
    const g = ctx!.createGain();
    g.gain.value = gain * (0.4 + Math.random() * 0.6);
    const pan = ctx!.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    source.connect(g).connect(pan).connect(bus.trąbki);
    source.start();
  }

  function voice(): Voice {
    const source = loop('engine');
    const gain = ctx!.createGain();
    gain.gain.value = 0;
    const pan = ctx!.createStereoPanner();
    source.connect(gain).connect(pan).connect(bus.rywale);
    source.start(0, Math.random() * source.buffer!.duration); // inaczej cztery pętle grają unisono
    return { source, gain, pan, fallen: false, own: false };
  }

  /** Cztery silniki pod taśmą z nagrania; po pójściu taśmy przechodzą w silniki z gry. */
  function startSounds(next: State['phase']) {
    const now = ctx!.currentTime;
    const waiting = next === 'ready' || next === 'set';
    if (waiting && !hold) {
      const source = loop('start-hold');
      const gain = ctx!.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + 0.4);
      source.connect(gain).connect(bus.silnik);
      source.start();
      hold = { source, gain };
    } else if (!waiting && hold) {
      hold.gain.gain.setTargetAtTime(0, now, 0.05);
      hold.source.stop(now + 0.4);
      hold = null;
    }
    if (next === 'racing' && (phase === 'ready' || phase === 'set')) {
      const source = ctx!.createBufferSource();
      source.buffer = buffers['start-go'];
      source.connect(bus.silnik);
      source.start();
      opening = source;
      goAt = now;
      horn();
    }
    if (next === 'falseStart') horn();
  }

  /** `ears`: kamery graczy; gracz i ma kamerę i. */
  function engine(v: Voice, b: Bike, i: number, state: State, ears: Listener[], live: number) {
    const own = i < ears.length;
    if (own !== v.own) {
      v.pan.disconnect();
      v.pan.connect(own ? bus.silnik : bus.rywale);
      v.own = own;
    }
    // rywala słychać z bliższej kamery
    const near = (l: Listener) => Math.hypot(b.x - l.x, b.y - l.y);
    const k = own ? i : ears.reduce((best, l, n) => (near(l) < near(ears[best]!) ? n : best), 0);
    const ear = ears[k]!;
    const me = state.bikes[k]!;
    const now = ctx!.currentTime;
    const speed = speedOf(b);
    // obroty: rosną z prędkością, buksujące w ślizgu koło dodaje; bez gazu wolne obroty
    let rate = 0.55 + b.throttle * (0.3 + 0.3 * Math.min(1, speed / 25) + 0.2 * Math.min(1, Math.abs(b.slip)));
    let level = 0.35 + 0.65 * b.throttle;
    const dx = b.x - ear.x;
    const dy = b.y - ear.y;
    const dist = Math.hypot(dx, dy);
    if (!own) {
      level *= 1 / (1 + (dist / 9) ** 2);
      // Doppler względem gracza: zbliżający się brzmi wyżej
      const closing = -((b.vx - me.vx) * dx + (b.vy - me.vy) * dy) / Math.max(dist, 1);
      rate *= 1 + clamp(closing, -30, 30) / 340;
      rate *= 1 + (i - 2) * 0.025; // każdy silnik trochę inny
    }
    if (b.fallen && !v.fallen) horn(0.5);
    v.fallen = b.fallen;
    if (isOut(b)) level = 0;
    v.source.playbackRate.setTargetAtTime(rate, now, 0.08);
    v.gain.gain.setTargetAtTime(level * live, now, 0.08);
    const side = Math.sin(wrapAngle(Math.atan2(dy, dx) - ear.heading)); // dodatnie = po lewej
    // w split screenie silnik gracza gra po stronie jego połowy ekranu
    const stereo = own ? (ears.length > 1 ? (i === 0 ? -0.6 : 0.6) : 0) : clamp(-side, -1, 1) * 0.8;
    v.pan.pan.setTargetAtTime(stereo, now, 0.05);
  }

  addEventListener('keydown', (e) => {
    unlock();
    if (e.code === 'KeyM' && !e.repeat) toggle();
  });
  addEventListener('pointerdown', unlock);
  addEventListener('touchend', unlock); // iPhone odblokowuje dźwięk dopiero po puszczeniu palca
  document.addEventListener('visibilitychange', () => void (document.hidden ? ctx?.suspend() : ctx?.resume()));

  return {
    volume,
    toggle,
    muted: () => muted,
    onChange: (listener: () => void) => void listeners.push(listener),
    /**
     * Wołane co klatkę; `heat` mówi, czy trwa bieg (przy wynikach silniki milczą),
     * `menu`, czy ma być całkiem cicho.
     */
    update(heat: boolean, menu: boolean, state: State, ears: Listener[]) {
      if (!ready || !ctx) return;
      const now = ctx.currentTime;
      for (const key of Object.keys(volume) as (keyof typeof volume)[]) {
        bus[key].gain.setTargetAtTime(menu ? 0 : volume[key], now, menu ? 0.05 : 0.2);
      }

      if (heat) {
        const next = state.phase;
        if (next !== phase || !inHeat) startSounds(next);
        phase = next;
      } else if (inHeat) {
        startSounds('finished'); // tylko wycisza silniki pod taśmą
        phase = null;
        goAt = -100;
        opening?.stop();
        opening = null;
      }
      inHeat = heat;

      const done = heat && state.bikes.slice(0, ears.length).some((b) => b.finishTime !== null);
      if (done && !finished) {
        horn();
        horn();
      }
      finished = done;

      if (now > nextHorn) {
        horn(0.6);
        nextHorn = now + 6 + Math.random() * 12;
      }

      // silniki z gry wchodzą, gdy cichnie nagranie startu
      const racing = heat && (state.phase === 'racing' || state.phase === 'finished');
      const live = racing ? clamp((now - goAt - 1) / 2, 0, 1) : 0;
      state.bikes.forEach((b, i) => engine((voices[i] ??= voice()), b, i, state, ears, live));
    },
  };
}

function readMuted() {
  try {
    return localStorage.getItem('zuzel.mute') === '1';
  } catch {
    return false;
  }
}
