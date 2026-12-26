import { createLlmClient } from '@krikbuzz/ai';
import { createApp } from './app.ts';
import { loadConfig } from './config/env.ts';
import { connect } from './db/connect.ts';
import { mongoBallSource } from './realtime/ball-source.ts';
import { createRealtime } from './realtime/gateway.ts';
import { subscribeToBalls } from './realtime/redis-subscriber.ts';

const config = loadConfig(process.env);
const database = await connect(config.mongoUrl, config.mongoDb);
const app = createApp({
  db: database.db,
  jwtSecret: config.jwtSecret,
  now: Date.now,
  predictionWindow: config.predictionWindow,
  llm: config.llm && createLlmClient(config.llm),
  askDailyCap: config.askDailyCap,
  log: (message) => console.warn(message),
});
console.log(config.llm ? `Ask reads questions with ${config.llm.provider} (${config.llm.model})` : 'Ask reads questions by keywords only');
const realtime = createRealtime({ source: mongoBallSource(database.db), now: Date.now });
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
      await realtime.close(); // 1012 tells clients to reconnect elsewhere
      await subscription?.close();
      server.close(() => void database.close().then(() => process.exit(0)));
      server.closeIdleConnections();
    })();
  });
}
