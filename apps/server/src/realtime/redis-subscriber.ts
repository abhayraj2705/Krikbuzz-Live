import { Redis } from 'ioredis';
import type { Realtime } from './gateway.ts';

export const BALL_CHANNEL_PREFIX = 'balls:';
/** Chat, cheers, retractions and innings summaries: messages every server sends to its own fans of a match. */
export const EVENT_CHANNEL_PREFIX = 'events:';

/**
 * Passes what is published on Redis to the hubs: balls (only hints, see MatchHub) and events, which every
 * server broadcasts to its own clients, so a chat message posted to one server reaches fans on all of them.
 * The subscriber keeps ioredis's default offline queue, so it resubscribes by itself after Redis restarts.
 */
export async function subscribeToRedis(url: string, realtime: Realtime, log: (message: string) => void) {
  const redis = new Redis(url, { lazyConnect: true });
  redis.on('error', (error: Error) => log(`Redis subscriber: ${error.message}`));
  redis.on('pmessage', (_pattern: string, channel: string, message: string) => {
    if (channel.startsWith(BALL_CHANNEL_PREFIX)) realtime.onPublished(channel.slice(BALL_CHANNEL_PREFIX.length), message);
    else if (channel.startsWith(EVENT_CHANNEL_PREFIX)) realtime.broadcast(channel.slice(EVENT_CHANNEL_PREFIX.length), message);
  });
  await redis.connect();
  await redis.psubscribe(`${BALL_CHANNEL_PREFIX}*`, `${EVENT_CHANNEL_PREFIX}*`);
  return { close: () => redis.quit().then(() => undefined) };
}
