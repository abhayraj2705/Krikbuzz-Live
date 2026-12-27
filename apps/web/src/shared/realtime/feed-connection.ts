import type {
  BallMessage,
  ChatEvent,
  ChatRetractedEvent,
  CheerEvent,
  CommentaryMessage,
  ResetMessage,
  SummaryEvent,
} from '@krikbuzz/contracts';

/** connecting: the first attempt. live: open. reconnecting: trying again. offline: the browser has no network. */
export type FeedStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

/** The part of a browser WebSocket we use, so tests can pass a fake. */
export interface SocketLike {
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  close(code?: number, reason?: string): void;
}

export interface FeedListener {
  onBall(ball: BallMessage): void;
  onReset(reset: ResetMessage): void;
  /** A live line replacing the commentary of a ball already delivered. */
  onCommentary?(commentary: CommentaryMessage): void;
  /** A chat message just posted. It has no seq: chat missed while disconnected is fetched again, not replayed. */
  onChat?(event: ChatEvent): void;
  /** A posted chat message that a later check flagged. */
  onChatRetracted?(event: ChatRetractedEvent): void;
  /** A fan just cheered. Never stored or replayed. */
  onCheer?(event: CheerEvent): void;
  /** A finished innings' summary, or a better wording of one already sent. */
  onSummary?(event: SummaryEvent): void;
  onStatus(status: FeedStatus): void;
}

export interface FeedConnectionOptions {
  url: (since: number | null) => string;
  createSocket: (url: string) => SocketLike;
  win: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  doc: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & { visibilityState: DocumentVisibilityState };
  isOnline: () => boolean;
  random: () => number;
  listener: FeedListener;
}

/** No message for this long means the connection is dead, even if the browser has not noticed. */
export const SILENCE_MS = 8000;
const FIRST_STEP_MS = 1000;
const MAX_STEP_MS = 15_000;

/**
 * One match's ball feed. Hands balls to the listener exactly once and in seq order, and reconnects from the
 * last seq it has: on a gap, a drop, 8 s of silence, the network returning or the tab becoming visible.
 */
export class FeedConnection {
  #lastSeq: number | null = null;
  #status: FeedStatus = 'connecting';
  #socket: SocketLike | null = null;
  #attempts = 0;
  #started = false;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #silenceTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #o: FeedConnectionOptions;

  constructor(options: FeedConnectionOptions) {
    this.#o = options;
  }

  get lastSeq() {
    return this.#lastSeq;
  }

  get status() {
    return this.#status;
  }

  /** since: the last seq the caller already has, 0 for the whole replay window, or null for new balls only. */
  start(since: number | null) {
    this.#lastSeq = since;
    this.#o.win.addEventListener('online', this.#onOnline);
    this.#o.win.addEventListener('offline', this.#onOffline);
    this.#o.doc.addEventListener('visibilitychange', this.#onVisible);
    this.#connect();
  }

  stop() {
    this.#o.win.removeEventListener('online', this.#onOnline);
    this.#o.win.removeEventListener('offline', this.#onOffline);
    this.#o.doc.removeEventListener('visibilitychange', this.#onVisible);
    this.#drop();
  }

  #setStatus(status: FeedStatus) {
    if (status === this.#status && this.#started) return;
    this.#status = status;
    this.#o.listener.onStatus(status);
  }

  #connect() {
    this.#drop();
    this.#setStatus(this.#started ? 'reconnecting' : 'connecting');
    this.#started = true;
    const socket = this.#o.createSocket(this.#o.url(this.#lastSeq));
    this.#socket = socket;
    this.#armSilence();
    socket.onopen = () => {
      if (socket === this.#socket) this.#setStatus('live');
    };
    socket.onmessage = (event) => {
      if (socket === this.#socket) this.#onMessage(event.data);
    };
    socket.onclose = () => {
      if (socket !== this.#socket) return;
      this.#socket = null;
      this.#retryLater();
    };
  }

  /** Closes the current socket, if any, and cancels every timer. Events from it are ignored from now on. */
  #drop() {
    clearTimeout(this.#retryTimer);
    clearTimeout(this.#silenceTimer);
    const socket = this.#socket;
    this.#socket = null;
    socket?.close();
  }

  #armSilence() {
    clearTimeout(this.#silenceTimer);
    this.#silenceTimer = setTimeout(() => this.#reconnectNow(), SILENCE_MS);
  }

  /** Replaces the socket on the next tick, without backoff. */
  #reconnectNow() {
    this.#drop();
    this.#retryTimer = setTimeout(() => this.#connect(), 0);
  }

  #retryLater() {
    this.#drop();
    if (!this.#o.isOnline()) {
      this.#setStatus('offline');
      return;
    }
    this.#setStatus('reconnecting');
    // Exponential backoff with jitter, so a restarted server is not hit by every client at the same moment.
    const step = Math.min(MAX_STEP_MS, FIRST_STEP_MS * 2 ** this.#attempts);
    this.#attempts++;
    this.#retryTimer = setTimeout(() => this.#connect(), step * (0.5 + this.#o.random() * 0.5));
  }

  #onMessage(data: unknown) {
    this.#armSilence();
    let message: unknown;
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') return;
    const { type } = message as { type?: unknown };
    if (type === 'ball') this.#onBall(message as BallMessage);
    else if (type === 'reset') this.#onReset(message as ResetMessage);
    else if (type === 'commentary') this.#onCommentary(message as CommentaryMessage);
    else if (type === 'chat') this.#onChat(message as ChatEvent);
    else if (type === 'chat_retracted') this.#onChatRetracted(message as ChatRetractedEvent);
    else if (type === 'cheer') this.#o.listener.onCheer?.(message as CheerEvent);
    else if (type === 'summary') this.#onSummary(message as SummaryEvent);
  }

  #onSummary(event: SummaryEvent) {
    const s = event.summary as Partial<SummaryEvent['summary']> | undefined;
    if (typeof s?.matchId !== 'string' || typeof s.loop !== 'number' || typeof s.innings !== 'number') return;
    if (!Array.isArray(s.lines) || !s.lines.every((l) => typeof l === 'string') || !Array.isArray(s.highlights)) return;
    this.#o.listener.onSummary?.(event);
  }

  #onChat(event: ChatEvent) {
    const m = event.message as Partial<ChatEvent['message']> | undefined;
    if (typeof m?.id !== 'string' || typeof m.text !== 'string' || typeof m.name !== 'string') return;
    this.#o.listener.onChat?.(event);
  }

  #onChatRetracted(event: ChatRetractedEvent) {
    if (typeof event.id !== 'string') return;
    this.#o.listener.onChatRetracted?.(event);
  }

  #onCommentary(commentary: CommentaryMessage) {
    const { ballSeq, text } = commentary;
    // Only for a ball already delivered; a ball still to come carries its newest line.
    if (typeof ballSeq !== 'number' || typeof text !== 'string' || this.#lastSeq === null || ballSeq > this.#lastSeq) return;
    this.#o.listener.onCommentary?.(commentary);
  }

  #onBall(ball: BallMessage) {
    const last = this.#lastSeq;
    if (last !== null && ball.seq <= last) return; // already have it
    if (last !== null && ball.seq !== last + 1) {
      this.#reconnectNow(); // a gap: ask again from the last ball we have
      return;
    }
    this.#lastSeq = ball.seq;
    this.#attempts = 0;
    this.#o.listener.onBall(ball);
  }

  #onReset(reset: ResetMessage) {
    // Move the last seq, or our own gap check would reconnect forever.
    this.#lastSeq = reset.reason === 'expired' ? reset.oldestSeq - 1 : reset.head;
    this.#o.listener.onReset(reset);
  }

  readonly #onOnline = () => {
    if (this.#status === 'live') return;
    this.#attempts = 0;
    this.#connect();
  };

  readonly #onOffline = () => {
    this.#drop();
    this.#setStatus('offline');
  };

  readonly #onVisible = () => {
    if (this.#o.doc.visibilityState !== 'visible' || this.#status === 'live' || !this.#o.isOnline()) return;
    this.#connect();
  };
}
