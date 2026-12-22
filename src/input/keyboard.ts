import type { Input } from '../sim/types';

/** Klawiatura → abstrakcyjne wejście. Dotyk dostanie taki sam interfejs. */
export interface Controls {
  sample(): Input;
  reset(): void;
}

export type Command = 'go' | 'reset' | 'results' | 'menu' | 'abandon' | 'camera' | { level: number } | { track: number };

/** Lewy zestaw: A D i W; prawy: strzałki i spacja. */
const PADS = [
  { left: 'KeyA', right: 'KeyD', start: 'KeyW' },
  { left: 'ArrowLeft', right: 'ArrowRight', start: 'Space' },
];

export function createKeyboard(onCommand: (c: Command) => void) {
  const pads = PADS.map((keys) => ({ keys, left: false, right: false, started: false })); // po ruszeniu silnik ciągnie sam

  addEventListener('keydown', (e) => {
    let used = false;
    for (const pad of pads) {
      if (e.code === pad.keys.left) pad.left = used = true;
      else if (e.code === pad.keys.right) pad.right = used = true;
      else if (e.code === pad.keys.start) {
        if (!e.repeat) pad.started = true;
        used = true;
      }
    }
    if (!used) {
      if (e.code === 'Enter' && !e.repeat) onCommand('go');
      else if (/^Digit[123]$/.test(e.code)) onCommand({ level: Number(e.code.slice(5)) - 1 });
      else if (e.code === 'Escape') onCommand('menu');
      else if (e.code === 'KeyR' && !e.repeat) onCommand('reset');
      else if (e.code === 'KeyC' && !e.repeat) onCommand('camera');
      else return;
    }
    e.preventDefault();
  });
  addEventListener('keyup', (e) => {
    for (const pad of pads) {
      if (e.code === pad.keys.left) pad.left = false;
      if (e.code === pad.keys.right) pad.right = false;
    }
  });
  addEventListener('blur', () => pads.forEach((pad) => (pad.left = pad.right = false)));

  const [wasd, arrows] = pads.map(
    (pad): Controls => ({
      sample: () => ({ throttle: pad.started ? 1 : 0, steer: Number(pad.right) - Number(pad.left) }),
      reset: () => {
        pad.started = false;
      },
    }),
  );
  const arrow = pads[1]!;
  return {
    /** Przyciski dotykowe naciskają to samo co strzałki i spacja. */
    touch: {
      hold: (side: 'left' | 'right', down: boolean) => {
        arrow[side] = down;
      },
      start: () => {
        arrow.started = true;
      },
      started: () => arrow.started,
    },
    /** Sterowania w kolejności zawodników; samotny gracz jeździ strzałkami. */
    forPlayers: (players: number): Controls[] => (players > 1 ? [wasd!, arrows!] : [arrows!]),
    reset: () => {
      wasd!.reset();
      arrows!.reset();
    },
  };
}
