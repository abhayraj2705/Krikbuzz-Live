import type { RequestHandler } from 'express';

/**
 * Lets the listed web origins call the API from the browser, such as the app on Vercel calling the API on its
 * own host. Any other origin gets no CORS headers, so its browser refuses the reply. Auth is a Bearer token,
 * not a cookie, so credentials are never allowed. The WebSocket needs none of this: browsers do not apply CORS
 * to it, and the feed is public.
 */
export function cors(origins: readonly string[]): RequestHandler {
  const allowed = new Set(origins);
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin === undefined || !allowed.has(origin)) {
      if (origins.length > 0) res.vary('Origin');
      next();
      return;
    }
    res.vary('Origin');
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
      res.setHeader('Access-Control-Max-Age', '600');
      res.status(204).end();
      return;
    }
    next();
  };
}
