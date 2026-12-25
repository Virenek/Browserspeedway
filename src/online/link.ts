/** Połączenie z przekaźnikiem: samo wraca po zerwaniu i daje znak życia. Bez DOM. */
import { PING, PONG, REFUSED } from './wire';

const PING_EVERY = 20_000; // ms
/** Przerwy przed kolejnymi próbami; po ostatniej uznajemy, że łączności nie ma. */
const RETRY = [200, 500, 1000, 2000, 4000, 8000, 15_000, 15_000];

export interface LinkHooks {
  /** `again`: to powrót po zerwaniu, a nie pierwsze połączenie */
  open?(again: boolean): void;
  frame(text: string): void;
  /** nie wrócimy: serwer odmówił albo próby się skończyły */
  lost?(): void;
}

export interface Link {
  /** Bez połączenia wiadomość przepada; paczki wejść i tak powtarzają ostatnie zmiany. */
  send(frame: string): void;
  close(): void;
}

export function connect(url: string, hooks: LinkHooks): Link {
  let socket: WebSocket;
  let done = false;
  let opened = false;
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** kiedy ostatnio cokolwiek przyszło: zerwane Wi-Fi potrafi długo udawać otwarte połączenie */
  let heard = Date.now();

  const stop = () => {
    done = true;
    clearTimeout(retry);
    clearInterval(beat);
  };
  const open = () => {
    const ws = (socket = new WebSocket(url));
    heard = Date.now();
    ws.onopen = () => {
      heard = Date.now();
      attempt = 0;
      hooks.open?.(opened);
      opened = true;
    };
    ws.onmessage = ({ data }) => {
      heard = Date.now();
      if (ws === socket && !done && typeof data === 'string' && data !== PONG) hooks.frame(data);
    };
    ws.onclose = ({ code }) => {
      if (ws !== socket || done) return;
      const wait = RETRY[attempt++];
      if (code === REFUSED || wait === undefined) {
        stop();
        hooks.lost?.();
      } else retry = setTimeout(open, wait);
    };
  };
  const beat = setInterval(() => {
    if (socket.readyState !== WebSocket.OPEN) return;
    // karta w tle bije raz na minutę, więc cisza liczy się dopiero po dwóch takich przerwach
    if (Date.now() - heard > 130_000) {
      const old = socket;
      open();
      old.close();
    } else socket.send(PING);
  }, PING_EVERY);
  open();

  return {
    send(frame) {
      if (socket.readyState === WebSocket.OPEN) socket.send(frame);
    },
    close() {
      stop();
      socket.close(1000);
    },
  };
}
