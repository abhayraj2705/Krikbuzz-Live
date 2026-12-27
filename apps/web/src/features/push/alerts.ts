import type { PushKeyReply, PushSubscribeReply } from '@krikbuzz/contracts';
import { getJson, sendJson } from '../../shared/api/http.ts';

/** The browser features wicket alerts use, passed in so tests can fake them. */
export interface PushEnv {
  /** The service worker registration, or undefined when there is none (development, or unsupported). */
  registration(): Promise<ServiceWorkerRegistration | undefined>;
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
}

export const browserPushEnv: PushEnv | null =
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
    ? {
        registration: () => navigator.serviceWorker.getRegistration(),
        permission: () => Notification.permission,
        requestPermission: () => Notification.requestPermission(),
      }
    : null;

/** Which match's alerts this browser has on, so the button knows after a reload. */
interface Saved {
  loop: number;
  endpoint: string;
}
const savedKey = (matchId: string) => `krikbuzz:alerts:${matchId}`;

export function savedAlerts(matchId: string): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(savedKey(matchId)) ?? 'null') as Saved | null;
    return saved && typeof saved.loop === 'number' && typeof saved.endpoint === 'string' ? saved : null;
  } catch {
    return null;
  }
}

/** The VAPID key, base64url, as the bytes PushManager.subscribe wants. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '='));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export class AlertsError extends Error {}

/**
 * Turns wicket alerts on for the match being played: asks to show notifications, subscribes this browser with
 * the server's key, and registers it for the match. They stop by themselves when the match ends.
 */
export async function turnOnAlerts(env: PushEnv, matchId: string, token: string): Promise<PushSubscribeReply> {
  const registration = await env.registration();
  if (!registration) throw new AlertsError('Wicket alerts need the app installed from this site, and a browser that supports them.');
  const { publicKey } = await getJson<PushKeyReply>('/api/push/key');
  if (!publicKey) throw new AlertsError('Wicket alerts are not available right now.');
  const permission = env.permission() === 'granted' ? 'granted' : await env.requestPermission();
  if (permission !== 'granted') throw new AlertsError('Notifications are blocked. Allow them for this site in your browser settings.');
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  const reply = await sendJson<PushSubscribeReply>('POST', `/api/matches/${matchId}/push`, { subscription: subscription.toJSON() }, token);
  localStorage.setItem(savedKey(matchId), JSON.stringify({ loop: reply.loop, endpoint: subscription.endpoint } satisfies Saved));
  return reply;
}

/** Turns them off for this match. The browser's subscription stays, for other matches. */
export async function turnOffAlerts(matchId: string, token: string): Promise<void> {
  const saved = savedAlerts(matchId);
  localStorage.removeItem(savedKey(matchId));
  if (saved) await sendJson<void>('DELETE', `/api/matches/${matchId}/push`, { endpoint: saved.endpoint }, token);
}
