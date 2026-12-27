/** Counts uses per key. Async when the count is shared in Redis, so callers always await it. */
export interface RateLimiter {
  /** Counts one use. False, and not counted, when the key has none left. */
  take(key: string): boolean | Promise<boolean>;
}

export interface RateRule {
  /** Names the limit, so two limits never share counts: "chat", "cheers", "ask". */
  name: string;
  max: number;
  windowMs: number;
}

/** Makes the app's rate limits. In memory for one server; shared in Redis when there are several (phase 10). */
export type RateLimits = (rule: RateRule) => RateLimiter;

/** Limits kept in this process: the whole count when there is one server, and the fallback when Redis fails. */
export const memoryLimits =
  (now: () => number): RateLimits =>
  ({ max, windowMs }) =>
    createSlidingRateLimit({ max, windowMs, now });

/**
 * Allows `max` uses per key in any `windowMs`, measured back from each use, so no burst across a window's edge
 * gets through: "5 in 10 seconds" means 5 in every 10 seconds. Costs one timestamp per use. In memory, so each
 * server keeps its own count.
 */
export function createSlidingRateLimit({ max, windowMs, now }: { max: number; windowMs: number; now: () => number }) {
  const uses = new Map<string, number[]>();
  let nextSweep = 0;
  return {
    /** Counts one use. False, and not counted, when the key already has `max` in the last window. */
    take(key: string): boolean {
      const time = now();
      if (time >= nextSweep) {
        // Forget keys with nothing in the window, so the map cannot grow without end.
        for (const [k, times] of uses) if (times.at(-1)! <= time - windowMs) uses.delete(k);
        nextSweep = time + windowMs;
      }
      const times = (uses.get(key) ?? []).filter((t) => t > time - windowMs);
      if (times.length >= max) {
        uses.set(key, times);
        return false;
      }
      times.push(time);
      uses.set(key, times);
      return true;
    },
    get size() {
      return uses.size;
    },
  };
}
