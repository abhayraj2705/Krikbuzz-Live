export type Since = { kind: 'live' } | { kind: 'from'; seq: number };

/**
 * Reads the `since` query value of a WebSocket URL. Missing means live only.
 * Anything but a plain non-negative integer is invalid, and the socket is closed with 1008.
 */
export function parseSince(raw: string | null): Since | { kind: 'invalid' } {
  if (raw === null) return { kind: 'live' };
  if (!/^\d{1,15}$/.test(raw)) return { kind: 'invalid' };
  return { kind: 'from', seq: Number(raw) };
}
