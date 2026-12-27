/**
 * The last copy of a few API replies, kept on the device so the app can open with no network and show the
 * last scorecard it saw, with when that was. Storage can be full, blocked or cleared at any time, so every
 * call here fails quietly: the app then simply has nothing saved.
 */
const PREFIX = 'krikbuzz:v1:';

export interface Saved<T> {
  data: T;
  /** When the reply arrived, in ms since the epoch. */
  at: number;
}

export function save(key: string, data: unknown, at: number): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ data, at }));
  } catch {
    // Full or blocked: the copy is a nicety, never a requirement.
  }
}

export function loadSaved<T>(key: string): Saved<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<Saved<T>> | null;
    if (!parsed || typeof parsed.at !== 'number' || !('data' in parsed)) return null;
    return { data: parsed.data as T, at: parsed.at };
  } catch {
    return null;
  }
}

/**
 * Options for a query whose replies are saved: it starts from the saved copy, marked with its real age so it
 * is fetched again at once, and saves each new reply. Offline, the fetch fails and the saved copy stays.
 */
export function savedQuery<T>(key: string, fetcher: () => Promise<T>, now: () => number = Date.now) {
  return {
    queryFn: async () => {
      const data = await fetcher();
      save(key, data, now());
      return data;
    },
    initialData: () => loadSaved<T>(key)?.data,
    initialDataUpdatedAt: () => loadSaved<T>(key)?.at,
  };
}
