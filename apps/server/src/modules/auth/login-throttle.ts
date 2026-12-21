interface Options {
  max: number;
  windowMs: number;
  now: () => number;
}

/** Counts login attempts per email in a fixed window. In memory, so each server keeps its own count. */
export class LoginThrottle {
  // Entries are added in time order and never extended, so the oldest is always first.
  readonly #entries = new Map<string, { count: number; endsAt: number }>();
  readonly #options: Options;

  constructor(options: Options) {
    this.#options = options;
  }

  get size() {
    return this.#entries.size;
  }

  blocked(email: string): boolean {
    this.#prune();
    return (this.#entries.get(email)?.count ?? 0) >= this.#options.max;
  }

  fail(email: string): void {
    this.#prune();
    const entry = this.#entries.get(email);
    if (entry) entry.count++;
    else this.#entries.set(email, { count: 1, endsAt: this.#options.now() + this.#options.windowMs });
  }

  clear(email: string): void {
    this.#entries.delete(email);
  }

  #prune(): void {
    const now = this.#options.now();
    for (const [email, entry] of this.#entries) {
      if (entry.endsAt > now) break;
      this.#entries.delete(email);
    }
  }
}
