import { BallRing } from './ball-ring.ts';
import type { BallSource } from './ball-source.ts';
import type { Since } from './since.ts';

/** The parts of a WebSocket the hub uses, so tests can pass a fake. */
export interface Socket {
  send(data: string): void;
  readonly bufferedAmount: number;
  readonly open: boolean;
  terminate(): void;
}

interface HubOptions {
  now: () => number;
  /** How often to check MongoDB for balls Redis did not deliver. */
  syncMs?: number;
}

const BATCH = 200;
const MAX_BUFFERED_BYTES = 1_000_000;
const RETRY_MS = 250;
const STALL_LIMIT_MS = 10_000;

export class Client {
  cursor: number;
  closed = false;
  stalledSince: number | null = null;
  retry: ReturnType<typeof setTimeout> | null = null;
  readonly socket: Socket;
  readonly #onClose: (client: Client) => void;

  constructor(socket: Socket, cursor: number, onClose: (client: Client) => void) {
    this.socket = socket;
    this.cursor = cursor;
    this.#onClose = onClose;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.retry) clearTimeout(this.retry);
    this.#onClose(this);
  }
}

/**
 * Fans out one match's balls. MongoDB is the truth: Redis messages only say that a new ball
 * may exist. The hub keeps a gap-free head, and fills any gap, or a lost last message, from
 * MongoDB. Each client has one cursor, so replayed and live balls arrive once, in order.
 */
export class MatchHub {
  readonly matchId: string;
  readonly #source: BallSource;
  readonly #options: Required<HubOptions>;
  readonly #clients = new Set<Client>();
  #ring = new BallRing(1);
  #timer: ReturnType<typeof setInterval> | null = null;
  #syncing: Promise<void> | null = null;
  #syncAgain = false;

  constructor(matchId: string, source: BallSource, options: HubOptions) {
    this.matchId = matchId;
    this.#source = source;
    this.#options = { syncMs: 500, ...options };
  }

  get head() {
    return this.#ring.head;
  }

  get clientCount() {
    return this.#clients.size;
  }

  /** Loads the replay window, then starts checking for missed balls. False if the match does not exist. */
  async start(): Promise<boolean> {
    const window = await this.#source.read(this.matchId, 0);
    if (!window) return false;
    this.#ring = new BallRing(window.oldestSeq);
    for (const ball of window.balls) this.#ring.append(ball);
    this.#timer = setInterval(() => void this.sync().catch(() => {}), this.#options.syncMs);
    this.#timer.unref?.();
    return true;
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    for (const client of this.#clients) client.close();
  }

  async connect(socket: Socket, since: Since): Promise<Client> {
    if (since.kind === 'from' && since.seq > this.head) await this.sync();
    const { oldestSeq, head } = this.#ring;
    let cursor = head;
    if (since.kind === 'from') {
      if (since.seq > head) {
        socket.send(JSON.stringify({ type: 'reset', reason: 'ahead', head }));
      } else if (since.seq > 0 && since.seq < oldestSeq - 1) {
        socket.send(JSON.stringify({ type: 'reset', reason: 'expired', oldestSeq }));
        cursor = oldestSeq - 1;
      } else {
        cursor = Math.max(since.seq, oldestSeq - 1);
      }
    }
    const client = new Client(socket, cursor, (c) => this.#clients.delete(c));
    this.#clients.add(client);
    this.#pump(client);
    return client;
  }

  /** A ball announced on Redis. Only a hint: anything but the next seq sends the hub to MongoDB. */
  onPublished(json: string): void {
    let seq: unknown;
    try {
      seq = (JSON.parse(json) as { seq?: unknown }).seq;
    } catch {
      return;
    }
    if (typeof seq !== 'number' || seq <= this.head) return;
    if (seq === this.head + 1 && this.#ring.append({ seq, json })) {
      this.#pumpAll();
      return;
    }
    void this.sync().catch(() => {});
  }

  /** Catches up from MongoDB. One at a time; a call made while one runs makes it run once more. */
  sync(): Promise<void> {
    if (this.#syncing) {
      this.#syncAgain = true;
      return this.#syncing;
    }
    this.#syncing = (async () => {
      do {
        this.#syncAgain = false;
        await this.#syncOnce();
      } while (this.#syncAgain);
    })().finally(() => {
      this.#syncing = null;
    });
    return this.#syncing;
  }

  async #syncOnce(): Promise<void> {
    const window = await this.#source.read(this.matchId, this.head);
    if (!window) return;
    this.#ring.trimBefore(window.oldestSeq);
    let added = false;
    for (const ball of window.balls) added = this.#ring.append(ball) || added;
    if (added) this.#pumpAll();
  }

  #pumpAll(): void {
    for (const client of this.#clients) this.#pump(client);
  }

  /**
   * Sends everything after the client's cursor. Synchronous on purpose: with no await inside,
   * a ball that arrives meanwhile cannot be missed or sent twice.
   */
  #pump(client: Client): void {
    const { socket } = client;
    while (!client.closed && socket.open && client.cursor < this.head) {
      if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
        const now = this.#options.now();
        client.stalledSince ??= now;
        if (now - client.stalledSince >= STALL_LIMIT_MS) {
          socket.terminate();
          client.close();
        } else if (!client.retry) {
          client.retry = setTimeout(() => {
            client.retry = null;
            this.#pump(client);
          }, RETRY_MS);
        }
        return;
      }
      client.stalledSince = null;
      if (client.cursor < this.#ring.oldestSeq - 1) {
        // Fell behind a window that moved on: tell the client, then carry on from the oldest ball kept.
        socket.send(JSON.stringify({ type: 'reset', reason: 'expired', oldestSeq: this.#ring.oldestSeq }));
        client.cursor = this.#ring.oldestSeq - 1;
      }
      for (const ball of this.#ring.after(client.cursor, BATCH)) {
        socket.send(ball.json);
        client.cursor = ball.seq;
      }
    }
  }
}
