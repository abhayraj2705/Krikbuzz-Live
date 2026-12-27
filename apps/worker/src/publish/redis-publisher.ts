import type { CommentaryMessage } from '@krikbuzz/contracts';
import type { Ball } from '@krikbuzz/store';
import { Redis } from 'ioredis';

/**
 * Announces each stored ball on Redis. Fire and forget: the ball is already in MongoDB,
 * and hubs find any ball Redis loses within half a second.
 * With the offline queue off, a Redis outage fails publishes at once instead of piling them
 * up, and every failure is caught, so it can never stop the match.
 */
export function createRedisPublisher(url: string, log: (message: string) => void) {
  const redis = new Redis(url, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  redis.on('error', (error: Error) => log(`Redis publisher: ${error.message}`));
  return {
    // An arrow function, so it can be passed around on its own.
    publish: (ball: Ball): void => {
      redis.publish(`balls:${ball.matchId}`, JSON.stringify(ball)).catch((error: Error) => {
        log(`Publish of ball ${ball.seq} failed: ${error.message}`);
      });
    },
    publishCommentary: (message: CommentaryMessage): void => {
      redis.publish(`balls:${message.matchId}`, JSON.stringify(message)).catch((error: Error) => {
        log(`Publish of the line for ball ${message.ballSeq} failed: ${error.message}`);
      });
    },
    /** An event for every hub to send to its fans, such as an innings summary. */
    publishEvent: (matchId: string, json: string): void => {
      redis.publish(`events:${matchId}`, json).catch((error: Error) => {
        log(`Publish of an event for ${matchId} failed: ${error.message}`);
      });
    },
    close: () => redis.quit().then(() => undefined, () => redis.disconnect()),
  };
}
