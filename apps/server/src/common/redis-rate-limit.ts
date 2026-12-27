import type { Redis } from 'ioredis';
import { memoryLimits, type RateLimits } from './rate-limit.ts';

/**
 * The sliding window in one Redis call, so two servers checking at once cannot both take the last use.
 * A sorted set per key holds the time of each use; uses older than the window are dropped first.
 */
const TAKE = `
local key, now, window, max, member = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3]), ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
if redis.call('ZCARD', key) >= max then return 0 end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return 1
`;

/**
 * Rate limits shared by every server through Redis, so a fan gets the same "5 messages in 10 seconds" whichever
 * hub Caddy sends each request to. If Redis fails, each limit falls back to this server's own count: fans can
 * then send up to that many per server, which beats refusing everyone or allowing anything.
 */
export function redisLimits(redis: Redis, now: () => number, log: (message: string) => void): RateLimits {
  const fallback = memoryLimits(now);
  let used = 0;
  let lastWarning = 0;
  return (rule) => {
    const local = fallback(rule);
    return {
      async take(key) {
        const time = now();
        try {
          const taken = await redis.eval(TAKE, 1, `limit:${rule.name}:${key}`, time, rule.windowMs, rule.max, `${time}-${++used}`);
          return taken === 1;
        } catch (error) {
          if (time - lastWarning > 60_000) {
            lastWarning = time;
            log(`Rate limits fell back to this server's own counts: ${(error as Error).message}`);
          }
          return local.take(key);
        }
      },
    };
  };
}
