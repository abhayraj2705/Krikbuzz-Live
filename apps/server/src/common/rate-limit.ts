/**
 * Allows `max` uses per key in a fixed window. In memory, so each server keeps its own count; with one
 * server, as here, that is the whole count.
 */
export function createRateLimit({ max, windowMs, now }: { max: number; windowMs: number; now: () => number }) {
  // Entries are added in time order and never extended, so the oldest is always first.
  const windows = new Map<string, { used: number; endsAt: number }>();
  return {
    /** Counts one use. False when the key has none left in this window. */
    take(key: string): boolean {
      const time = now();
      for (const [k, w] of windows) {
        if (w.endsAt > time) break;
        windows.delete(k);
      }
      const window = windows.get(key);
      if (!window) {
        windows.set(key, { used: 1, endsAt: time + windowMs });
        return true;
      }
      if (window.used >= max) return false;
      window.used++;
      return true;
    },
    get size() {
      return windows.size;
    },
  };
}

/**
 * Allows `max` uses per key in any `windowMs`, measured back from each use, so no burst across a window's edge
 * gets through: "5 in 10 seconds" means 5 in every 10 seconds. Costs one timestamp per use. In memory, like
 * createRateLimit.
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
