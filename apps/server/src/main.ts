import { createLlmClient, createModerator } from '@krikbuzz/ai';
import { createApp } from './app.ts';
import { createChatRechecker } from './modules/chat/chat.service.ts';
import { loadConfig } from './config/env.ts';
import { connect } from './db/connect.ts';
import { mongoBallSource } from './realtime/ball-source.ts';
import { createRealtime } from './realtime/gateway.ts';
import { subscribeToBalls } from './realtime/redis-subscriber.ts';

const config = loadConfig(process.env);
const database = await connect(config.mongoUrl, config.mongoDb);
const log = (message: string) => console.warn(message);
const llm = config.llm && createLlmClient(config.llm);
const realtime = createRealtime({ source: mongoBallSource(database.db), now: Date.now });
const broadcast = (matchId: string, json: string) => realtime.broadcast(matchId, json);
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
  corsOrigins: config.corsOrigins,
  log,
});
if (config.corsOrigins.length > 0) console.log(`Browsers may call the API from ${config.corsOrigins.join(', ')}`);
console.log(
  config.llm
    ? `Ask and chat moderation use ${config.llm.provider} (${config.llm.model})`
    : 'Ask reads questions by keywords only, and chat is moderated by word lists only',
);
const stopRechecks = createChatRechecker(database.db, { moderator, broadcast, log }).start(5000);
const subscription = config.redisUrl ? await subscribeToBalls(config.redisUrl, realtime, console.error) : null;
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
      server.close(() => void database.close().then(() => process.exit(0)));
      server.closeIdleConnections();
    })();
  });
}
