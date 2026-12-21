import { randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { DEMO_TEAMS, seededRng, simulate } from '@krikbuzz/cricket';
import { connect } from '@krikbuzz/store';
import { loadConfig } from './config/env.ts';
import { MatchWorker } from './match/match-worker.ts';
import { runForever } from './scheduler/tick-loop.ts';

const config = loadConfig(process.env);
const store = await connect(config.mongoUrl, config.mongoDb);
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

console.log(`Bowling a ball every ${config.tickMs} ms`);
await runForever(() => worker.tick(), {
  tickMs: config.tickMs,
  now: Date.now,
  sleep: (ms) => sleep(ms, undefined, { signal: stop.signal }).catch(() => {}),
  signal: stop.signal,
});
await store.close();
console.log('Stopped');
