import { Redis } from 'ioredis';
import type { Realtime } from './gateway.ts';

export const BALL_CHANNEL_PREFIX = 'balls:';

/**
 * Passes balls published on Redis to the hubs. The subscriber keeps ioredis's default
 * offline queue, so it resubscribes by itself after Redis restarts.
 */
export async function subscribeToBalls(url: string, realtime: Realtime, log: (message: string) => void) {
  const redis = new Redis(url, { lazyConnect: true });
  redis.on('error', (error: Error) => log(`Redis subscriber: ${error.message}`));
  redis.on('pmessage', (_pattern: string, channel: string, message: string) => {
    realtime.onPublished(channel.slice(BALL_CHANNEL_PREFIX.length), message);
  });
  await redis.connect();
  await redis.psubscribe(`${BALL_CHANNEL_PREFIX}*`);
  return { close: () => redis.quit().then(() => undefined) };
}
