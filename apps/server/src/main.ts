import { createLlmClient, createModerator } from '@krikbuzz/ai';
import { Redis } from 'ioredis';
import { createApp } from './app.ts';
import { memoryLimits } from './common/rate-limit.ts';
import { redisLimits } from './common/redis-rate-limit.ts';
import { createChatRechecker } from './modules/chat/chat.service.ts';
import { loadConfig } from './config/env.ts';
import { connect } from './db/connect.ts';
import { mongoBallSource } from './realtime/ball-source.ts';
import { createRealtime } from './realtime/gateway.ts';
import { redisBroadcast } from './realtime/redis-broadcast.ts';
import { subscribeToRedis } from './realtime/redis-subscriber.ts';

const config = loadConfig(process.env);
const database = await connect(config.mongoUrl, config.mongoDb);
const log = (message: string) => console.warn(message);
const llm = config.llm && createLlmClient(config.llm);
const realtime = createRealtime({ source: mongoBallSource(database.db), now: Date.now });
const local = (matchId: string, json: string) => realtime.broadcast(matchId, json);
// With Redis, events and rate limits are shared by every server (phase 10), so fans see one chat and one limit
// whichever server Caddy sends them to. Commands fail at once while Redis is down, and fall back to this server.
const redis = config.redisUrl ? new Redis(config.redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1 }) : null;
redis?.on('error', (error: Error) => log(`Redis: ${error.message}`));
const broadcast = redis ? redisBroadcast(redis, local, log) : local;
const limits = redis ? redisLimits(redis, Date.now, log) : memoryLimits(Date.now);
// One moderator for posting and rechecking, so both count against the same daily cap.
const moderator = createModerator({ llm, now: Date.now, dailyCap: config.moderationDailyCap, log });
const app = createApp({
  db: database.db,
  jwtSecret: config.jwtSecret,
  now: Date.now,
  predictionWindow: config.predictionWindow,
  llm,
  askDailyCap: config.askDailyCap,
  moderator,
  broadcast,
  limits,
  vapidPublicKey: config.vapidPublicKey,
  corsOrigins: config.corsOrigins,
  log,
});
console.log(config.vapidPublicKey ? 'Wicket alerts are on' : 'Wicket alerts are off: VAPID_PUBLIC_KEY is not set');
if (config.corsOrigins.length > 0) console.log(`Browsers may call the API from ${config.corsOrigins.join(', ')}`);
console.log(
  config.llm
    ? `Ask and chat moderation use ${config.llm.provider} (${config.llm.model})`
    : 'Ask reads questions by keywords only, and chat is moderated by word lists only',
);
const stopRechecks = createChatRechecker(database.db, { moderator, broadcast, log }).start(5000);
const subscription = config.redisUrl ? await subscribeToRedis(config.redisUrl, realtime, console.error) : null;
if (!subscription) console.warn('REDIS_URL is not set: hubs will find balls by polling MongoDB');

const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Listening on port ${config.port}`);
});
realtime.attach(server);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    void (async () => {
      stopRechecks();
      await realtime.close(); // 1012 tells clients to reconnect elsewhere
      await subscription?.close();
      await redis?.quit().catch(() => redis.disconnect());
      server.close(() => void database.close().then(() => process.exit(0)));
      server.closeIdleConnections();
    })();
  });
}
