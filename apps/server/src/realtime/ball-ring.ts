export interface RingEntry {
  seq: number;
  /** The ball, serialised once and sent as is to every client. */
  json: string;
}

/**
 * The replay window held in memory: a gap-free run of balls from oldestSeq to head.
 * Only the next seq can be appended, so the ring never has holes.
 */
export class BallRing {
  #entries: RingEntry[] = [];
  #oldestSeq: number;

  constructor(oldestSeq: number) {
    this.#oldestSeq = oldestSeq;
  }

  get oldestSeq() {
    return this.#oldestSeq;
  }

  /** The newest seq held, or oldestSeq - 1 when empty. */
  get head() {
    return this.#oldestSeq + this.#entries.length - 1;
  }

  /** Adds the ball only if it is exactly the next seq. */
  append(entry: RingEntry): boolean {
    if (entry.seq !== this.head + 1) return false;
    this.#entries.push(entry);
    return true;
  }

  /** Up to `limit` balls with seq greater than `cursor`, oldest first. */
  after(cursor: number, limit: number): RingEntry[] {
    const start = Math.max(0, cursor + 1 - this.#oldestSeq);
    return this.#entries.slice(start, start + limit);
  }

  /** Replaces a held ball's JSON. False if the seq is not held. */
  update(seq: number, change: (json: string) => string): boolean {
    const entry = this.#entries[seq - this.#oldestSeq];
    if (!entry || entry.seq !== seq) return false;
    entry.json = change(entry.json);
    return true;
  }

  /** Moves the window start forward when old loops leave the replay window. Never moves back. */
  trimBefore(oldestSeq: number): void {
    if (oldestSeq <= this.#oldestSeq) return;
    // Trimming past the head leaves the ring empty, with its head just before the new window.
    this.#entries.splice(0, oldestSeq - this.#oldestSeq);
    this.#oldestSeq = oldestSeq;
  }
}
