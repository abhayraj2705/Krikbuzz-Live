import { randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { DEMO_TEAMS, seededRng, simulate } from '@krikbuzz/cricket';
import { connect } from '@krikbuzz/store';
import { z } from 'zod';
import { runForever } from './loop.ts';
import { MatchWorker } from './worker.ts';

const env = z
  .object({
    MONGO_URL: z.string().min(1),
    MONGO_DB: z.string().min(1).default('krikbuzz'),
    TICK_MS: z.coerce.number().int().min(500).max(3000).default(2500),
  })
  .parse(process.env);

const store = await connect(env.MONGO_URL, env.MONGO_DB);
const rng = seededRng(randomInt(2 ** 31));
const worker = new MatchWorker({
  client: store.client,
  db: store.db,
  matchId: 'demo',
  teams: DEMO_TEAMS,
  simulate: (state) => simulate(state, rng),
  now: Date.now,
  log: (message, error) => console.error(message, error ?? ''),
});

const stop = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stop.abort());

console.log(`Bowling a ball every ${env.TICK_MS} ms`);
await runForever(() => worker.tick(), {
  tickMs: env.TICK_MS,
  now: Date.now,
  sleep: (ms) => sleep(ms, undefined, { signal: stop.signal }).catch(() => {}),
  signal: stop.signal,
});
await store.close();
console.log('Stopped');
