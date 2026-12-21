import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { connect } from './db.ts';

const config = loadConfig(process.env);
const database = await connect(config.mongoUrl, config.mongoDb);
const server = createApp({ db: database.db, jwtSecret: config.jwtSecret, now: Date.now }).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Listening on port ${config.port}`);
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    server.close(() => void database.close().then(() => process.exit(0)));
    server.closeIdleConnections();
  });
}
