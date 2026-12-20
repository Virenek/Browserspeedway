import type { Input } from '../sim/types';

/** Klawiatura → abstrakcyjne wejście. Dotyk dostanie taki sam interfejs. */
export interface Controls {
  sample(): Input;
  reset(): void;
}

export type Command = 'go' | 'reset' | 'camera' | 'menu' | { level: number };

export function createKeyboard(onCommand: (c: Command) => void): Controls {
  let left = false;
  let right = false;
  let started = false; // po ruszeniu silnik ciągnie sam

  addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft') left = true;
    else if (e.code === 'ArrowRight') right = true;
    else if (e.code === 'Space') {
      if (!e.repeat) started = true;
    } else if (e.code === 'Enter' && !e.repeat) onCommand('go');
    else if (/^Digit[123]$/.test(e.code)) onCommand({ level: Number(e.code.slice(5)) - 1 });
    else if (e.code === 'Escape') onCommand('menu');
    else if (e.code === 'KeyR' && !e.repeat) onCommand('reset');
    else if (e.code === 'KeyC' && !e.repeat) onCommand('camera');
    else return;
    e.preventDefault();
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft') left = false;
    if (e.code === 'ArrowRight') right = false;
  });
  addEventListener('blur', () => (left = right = false));

  return {
    sample: () => ({ throttle: started ? 1 : 0, steer: Number(right) - Number(left) }),
    reset: () => {
      started = false;
    },
  };
}
