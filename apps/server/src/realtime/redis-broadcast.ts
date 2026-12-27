import type { Redis } from 'ioredis';
import type { Broadcast } from '../modules/chat/chat.service.ts';
import { EVENT_CHANNEL_PREFIX } from './redis-subscriber.ts';

/**
 * Sends an event to a match's fans on every server: published on Redis, and broadcast by each server's
 * subscriber, this one's included, so it reaches local fans once. If the publish fails, this server's own fans
 * still get it; fans on other servers miss it until they next fetch the chat, as after a reconnect.
 */
export function redisBroadcast(redis: Redis, local: Broadcast, log: (message: string) => void): Broadcast {
  return (matchId, json) => {
    redis.publish(`${EVENT_CHANNEL_PREFIX}${matchId}`, json).catch((error: Error) => {
      log(`Event publish failed, sent to this server's fans only: ${error.message}`);
      local(matchId, json);
    });
  };
}
