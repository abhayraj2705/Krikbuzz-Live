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
