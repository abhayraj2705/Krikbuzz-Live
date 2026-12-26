import { BallRing, type RingEntry } from './ball-ring.ts';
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
/** Live lines held for balls not appended yet. A line waits a few balls at most, so this is plenty. */
const MAX_EARLY_LINES = 50;

const withLine = (json: string, text: string) =>
  JSON.stringify({ ...(JSON.parse(json) as object), commentary: text, commentarySource: 'live' });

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
  /**
   * Live lines that came before their ball. A read from MongoDB that started before the worker stored the
   * line returns the ball with its bank line; the held line is put in when that ball is appended.
   */
  readonly #earlyLines = new Map<number, string>();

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

  /**
   * A message published on Redis. A ball is only a hint: anything but the next seq sends the hub to MongoDB.
   * A commentary message carries a live line for a ball the worker has already updated in MongoDB.
   */
  onPublished(json: string): void {
    let message: { type?: unknown; seq?: unknown; ballSeq?: unknown; text?: unknown };
    try {
      message = JSON.parse(json) as typeof message;
    } catch {
      return;
    }
    if (message?.type === 'commentary') {
      this.#onCommentary(message.ballSeq, message.text);
      return;
    }
    const seq = message?.seq;
    if (typeof seq !== 'number' || seq <= this.head) return;
    if (seq === this.head + 1 && this.#append({ seq, json })) {
      this.#pumpAll();
      return;
    }
    void this.sync().catch(() => {});
  }

  /**
   * Puts the live line into the held ball, so clients that have not had it yet get the new text with it,
   * and tells the clients that already have it. A ball not held yet gets the line when it is appended.
   */
  #onCommentary(ballSeq: unknown, text: unknown): void {
    if (typeof ballSeq !== 'number' || typeof text !== 'string' || !text || text.length > 500) return;
    if (ballSeq > this.head) {
      if (this.#earlyLines.size >= MAX_EARLY_LINES) this.#earlyLines.delete(this.#earlyLines.keys().next().value!);
      this.#earlyLines.set(ballSeq, text);
      return;
    }
    const updated = this.#ring.update(ballSeq, (json) => withLine(json, text));
    if (!updated) return;
    const out = JSON.stringify({ type: 'commentary', matchId: this.matchId, ballSeq, text, source: 'live' });
    for (const client of this.#clients) {
      const { socket } = client;
      // A stalled client just misses the better line; it already has the bank line.
      if (client.closed || !socket.open || client.cursor < ballSeq || socket.bufferedAmount > MAX_BUFFERED_BYTES) continue;
      socket.send(out);
    }
  }

  /**
   * Sends a message that is not a ball, such as chat, to every client now. It has no seq, so it cannot break
   * any client's order; a client that is behind gets it ahead of balls it is still catching up on, which is
   * fine for chat. A stalled client misses it, and fetches the chat again when it reconnects.
   */
  broadcast(json: string): void {
    for (const client of this.#clients) {
      const { socket } = client;
      if (client.closed || !socket.open || socket.bufferedAmount > MAX_BUFFERED_BYTES) continue;
      socket.send(json);
    }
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
    for (const ball of window.balls) added = this.#append(ball) || added;
    if (added) this.#pumpAll();
  }

  /** Appends the next ball, with its live line if that came first. */
  #append(entry: RingEntry): boolean {
    const text = this.#earlyLines.get(entry.seq);
    const appended = this.#ring.append(text === undefined ? entry : { seq: entry.seq, json: withLine(entry.json, text) });
    if (appended && this.#earlyLines.size > 0) {
      for (const seq of this.#earlyLines.keys()) if (seq <= this.head) this.#earlyLines.delete(seq);
    }
    return appended;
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
