import { z } from 'zod';

/** The push services of Chrome, Edge, Firefox and Safari. A subscription may only point at one of these. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^(web\.push|[\w-]+\.push)\.apple\.com$/,
  /^[\w-]+\.notify\.windows\.com$/,
];

/**
 * True for an https URL on a known push service. Anything else is refused, so a fan cannot make the worker send
 * requests to an address of their choosing, such as a service inside the VM.
 */
export function isPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && url.port === '' && PUSH_HOSTS.some((host) => host.test(url.hostname));
}

const base64url = (min: number, max: number) => z.string().regex(new RegExp(`^[A-Za-z0-9_-]{${min},${max}}={0,2}$`));

/** POST /api/matches/:id/push: what the browser's PushSubscription.toJSON() gives. */
export const PushSubscribeBody = z.object({
  subscription: z.object({
    endpoint: z.string().max(2048).refine(isPushEndpoint, 'That is not a browser push service.'),
    keys: z.object({
      // A 65-byte P-256 point and a 16-byte secret.
      p256dh: base64url(86, 88),
      auth: base64url(21, 24),
    }),
  }),
});
export type PushSubscribeBody = z.infer<typeof PushSubscribeBody>;

/** DELETE /api/matches/:id/push */
export const PushUnsubscribeBody = z.object({ endpoint: z.string().max(2048) });

/** GET /api/push/key: the key browsers subscribe with, or null when this server sends no pushes. */
export interface PushKeyReply {
  publicKey: string | null;
}

/** Wicket alerts are on for this match until it ends: one match, so an endless match never becomes spam. */
export interface PushSubscribeReply {
  matchId: string;
  /** The match the alerts are for. */
  loop: number;
  /** ISO time. Alerts stop at the end of the match, or by this time at the latest. */
  expiresAt: string;
}

/** What a wicket alert carries to the service worker. */
export interface WicketPushMessage {
  title: string;
  body: string;
  /** Alerts for one match replace each other instead of piling up. */
  tag: string;
  /** The page to open when the alert is tapped. */
  url: string;
}
