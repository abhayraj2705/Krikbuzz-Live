/**
 * Where the API lives. Empty: on this page's own origin, as in development (through Vite's proxy) and when
 * one server serves both. Set VITE_API_URL at build time, such as https://api.example.com, when the app is
 * hosted elsewhere, as on Vercel. The API must then list this app's origin in CORS_ORIGINS.
 */
export const API_BASE = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

/** The URL for an API path such as /api/matches. */
export const apiUrl = (path: string, base = API_BASE) => base + path;

/** The WebSocket URL for a path and query such as /ws?matchId=demo: on the API's host, wss for https. */
export function socketUrl(pathAndQuery: string, base = API_BASE, page: Pick<Location, 'protocol' | 'host'> = location): string {
  const { protocol, host } = base ? new URL(base) : page;
  return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}${pathAndQuery}`;
}
