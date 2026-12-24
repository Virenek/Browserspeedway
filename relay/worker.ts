/**
 * Przekaźnik gry online na Cloudflare Durable Objects: jeden obiekt na pokój i jeden z listą publicznych pokoi.
 * Nie zna zasad gry. Pilnuje, kto jest w pokoju, i podaje wiadomości dalej.
 *
 * Między wiadomościami obiekt może zasnąć (Hibernation API, nie płacimy za czas), a wtedy pola klasy przepadają.
 * Dlatego dane graczy są przy połączeniach (`serializeAttachment`), a lista pokoi w `storage`.
 */
import { DurableObject } from 'cloudflare:workers';
import { CODE_LENGTH, parseCode, type PublicRoom } from '../src/online/room';
import { advert, LIST, MAX_FRAME, MESSAGE, PING, PONG, readMeta, REFUSED, type Meta } from '../src/online/wire';

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  LIST: DurableObjectNamespace<RoomList>;
}

/** Strony, z których wolno się łączyć: gra, jej podglądy z gałęzi i własny komputer. */
const ORIGIN = /^(https:\/\/((www\.)?speedwaygame\.pl|([a-z0-9-]+\.)?browserspeedway\.pages\.dev)|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Zapas ponad pola na starcie: ktoś może czekać na wolne. */
const MAX_SOCKETS = 12;
/** Co tyle sprawdzamy, czy ktoś nie zniknął bez pożegnania (np. telefon bez zasięgu). */
const SWEEP = 120_000;
/** Karta w tle daje znak najrzadziej co minutę. */
const SILENCE = 150_000;
/** Gracz wysyła kilkanaście wiadomości na sekundę; tyle w oknie to już nie gra. */
const FLOOD = { window: 5_000, frames: 600 };

/** Trzymane przy połączeniu, przeżywa uśpienie obiektu. */
interface Seat {
  id: string;
  /** zna go tylko ten gracz: `id` widzą wszyscy w pokoju, więc samo nie wystarcza do powrotu */
  key: string;
  since: number;
  meta: Meta | null;
}

const refuse = (status: number, text: string) => new Response(text, { status });

export default {
  async fetch(request: Request, env: Env) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return refuse(426, 'Przekaźnik gry Żużel.');
    if (!ORIGIN.test(request.headers.get('Origin') ?? '')) return refuse(403, 'Nieznana strona.');
    const { pathname } = new URL(request.url);
    if (pathname === '/lista') return env.LIST.getByName('lista').fetch(request);
    const code = pathname.startsWith('/pokoj/') ? pathname.slice(7) : '';
    if (code.length !== CODE_LENGTH || parseCode(code) !== code) return refuse(404, 'Nie ma takiego adresu.');
    return env.ROOMS.getByName(code).fetch(request);
  },
} satisfies ExportedHandler<Env>;

const send = (ws: WebSocket, frame: string) => {
  try {
    ws.send(frame);
  } catch {
    /* właśnie się rozłącza */
  }
};

const close = (ws: WebSocket, code: number, reason: string) => {
  try {
    ws.close(code, reason);
  } catch {
    /* już zamknięte */
  }
};

export class Room extends DurableObject<Env> {
  private frames = new WeakMap<WebSocket, { from: number; count: number }>();
  /** co ostatnio ogłoszono na liście; po uśpieniu nie wiadomo, więc ogłaszamy jeszcze raz */
  private announced: string | undefined;
  /** jeden uchwyt, bo tylko w jego obrębie wywołania zachowują kolejność */
  private list = this.env.LIST.getByName('lista');

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  private seat = (ws: WebSocket) => ws.deserializeAttachment() as Seat | null;

  private metas() {
    return this.ctx.getWebSockets().flatMap((ws) => this.seat(ws)?.meta ?? []);
  }

  override async fetch(request: Request) {
    const query = new URL(request.url).searchParams;
    const id = query.get('id') ?? '';
    const key = query.get('klucz') ?? '';
    if (!UUID.test(id) || !UUID.test(key)) return refuse(400, 'Zły adres.');
    const sockets = this.ctx.getWebSockets().filter((ws) => this.seat(ws));
    const old = sockets.filter((ws) => this.seat(ws)!.id === id);
    if (old.some((ws) => this.seat(ws)!.key !== key)) return refuse(403, 'Zajęte.');
    if (sockets.length - old.length >= MAX_SOCKETS) return refuse(503, 'Pokój jest pełny.');

    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    // powrót po zerwaniu: miejsce przechodzi na nowe połączenie, zanim stare zdąży wygasnąć
    const meta = old.map((ws) => this.seat(ws)!.meta).find(Boolean) ?? null;
    for (const ws of old) {
      ws.serializeAttachment(null);
      close(ws, 1000, 'Nowe połączenie.');
    }
    server.serializeAttachment({ id, key, since: Date.now(), meta } satisfies Seat);
    send(server, LIST + JSON.stringify(this.metas()));
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + SWEEP);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, frame: string | ArrayBuffer) {
    const seat = this.seat(ws);
    if (!seat) return;
    if (typeof frame !== 'string' || frame.length > MAX_FRAME) return this.expel(ws, 'Za duża wiadomość.');
    if (this.flooding(ws)) return this.expel(ws, 'Za dużo wiadomości.');
    if (frame[0] === MESSAGE) {
      if (!seat.meta) return;
      for (const other of this.ctx.getWebSockets()) if (other !== ws && this.seat(other)?.meta) send(other, frame);
    } else if (frame[0] === LIST) {
      const meta = readMeta(frame.slice(1), seat.id);
      if (!meta) return this.expel(ws, 'Złe dane.');
      if (meta.host && this.metas().some((m) => m.host && m.id !== seat.id)) return this.expel(ws, 'Pokój ma gospodarza.');
      ws.serializeAttachment({ ...seat, meta } satisfies Seat);
      await this.changed();
    }
  }

  override async webSocketClose(ws: WebSocket) {
    close(ws, 1000, ''); // bez tego gracz czekałby na potwierdzenie i nie zacząłby wracać
    await this.gone(ws);
  }

  override async webSocketError(ws: WebSocket) {
    await this.gone(ws);
  }

  override async alarm() {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const seat = this.seat(ws);
      const heard = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? seat?.since ?? 0;
      if (now - heard < SILENCE) continue;
      close(ws, 1001, 'Brak odpowiedzi.');
      await this.gone(ws);
    }
    // także po awarii, po której nikt nie wrócił: pokój znika z listy
    this.announced = undefined;
    await this.announce();
    if (this.ctx.getWebSockets().some((ws) => this.seat(ws))) await this.ctx.storage.setAlarm(now + SWEEP);
  }

  private flooding(ws: WebSocket) {
    const now = Date.now();
    let f = this.frames.get(ws);
    if (!f || now - f.from > FLOOD.window) this.frames.set(ws, (f = { from: now, count: 0 }));
    return ++f.count > FLOOD.frames;
  }

  private async expel(ws: WebSocket, reason: string) {
    close(ws, REFUSED, reason);
    await this.gone(ws);
  }

  private async gone(ws: WebSocket) {
    const seat = this.seat(ws);
    if (!seat) return;
    ws.serializeAttachment(null);
    if (seat.meta) await this.changed();
  }

  private async changed() {
    const frame = LIST + JSON.stringify(this.metas());
    for (const ws of this.ctx.getWebSockets()) if (this.seat(ws)) send(ws, frame);
    await this.announce();
  }

  private async announce() {
    const code = this.ctx.id.name;
    if (!code) return;
    const info = advert(code, this.metas());
    const text = JSON.stringify(info);
    if (text === this.announced) return;
    this.announced = text;
    try {
      await this.list.update(code, info);
    } catch {
      this.announced = undefined; // spróbujemy przy następnej zmianie albo alarmie
    }
  }
}

export class RoomList extends DurableObject<Env> {
  private rooms = new Map<string, PublicRoom>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    void ctx.blockConcurrencyWhile(async () => {
      this.rooms = await ctx.storage.list<PublicRoom>();
    });
  }

  private frame = () => LIST + JSON.stringify([...this.rooms.values()].slice(-50));

  override async fetch(_request: Request) {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    send(server, this.frame());
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Woła pokój, gdy zmieni się jego wpis; null zdejmuje go z listy. */
  async update(code: string, info: PublicRoom | null) {
    if (!info && !this.rooms.has(code)) return;
    if (info) {
      this.rooms.set(code, info);
      await this.ctx.storage.put(code, info);
    } else {
      this.rooms.delete(code);
      await this.ctx.storage.delete(code);
    }
    const frame = this.frame();
    for (const ws of this.ctx.getWebSockets()) send(ws, frame);
  }

  override async webSocketMessage(ws: WebSocket) {
    close(ws, REFUSED, 'Lista jest tylko do czytania.');
  }
}
