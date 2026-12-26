import { randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createCommentator, createLlmClient } from '@krikbuzz/ai';
import { DEMO_TEAMS, seededRng, simulate } from '@krikbuzz/cricket';
import { connect } from '@krikbuzz/store';
import { createLiveCommentary } from './commentary/live-commentary.ts';
import { loadConfig } from './config/env.ts';
import { MatchWorker } from './match/match-worker.ts';
import { createOverScorer } from './predictions/over-scorer.ts';
import { createRedisPublisher } from './publish/redis-publisher.ts';
import { runForever } from './scheduler/tick-loop.ts';

const config = loadConfig(process.env);
const store = await connect(config.mongoUrl, config.mongoDb);
const publisher = config.redisUrl ? createRedisPublisher(config.redisUrl, (m) => console.error(m)) : null;
if (!publisher) console.warn('REDIS_URL is not set: hubs will find balls by polling MongoDB');
const live =
  config.llm && publisher
    ? createLiveCommentary({
        db: store.db,
        commentator: createCommentator({
          llm: createLlmClient(config.llm),
          now: Date.now,
          dailyCap: config.liveDailyCap,
          log: (m) => console.warn(m),
        }),
        publish: publisher.publishCommentary,
        log: (message, error) => console.error(message, error ?? ''),
      })
    : null;
if (live) console.log(`Live commentary from ${config.llm!.provider} (${config.llm!.model})`);
else if (config.llm) console.warn('Live commentary needs REDIS_URL to reach the hubs: using the line bank only');
else console.log('Commentary from the line bank only');
const rng = seededRng(randomInt(2 ** 31));
const worker = new MatchWorker({
  client: store.client,
  db: store.db,
  matchId: 'demo',
  teams: DEMO_TEAMS,
  simulate: (state) => simulate(state, rng),
  now: Date.now,
  log: (message, error) => console.error(message, error ?? ''),
  publish: publisher?.publish,
  afterBall: live ? (ball, teams) => void live.start(ball, teams) : undefined,
});

const scorer = createOverScorer({ db: store.db, matchId: 'demo', now: Date.now });
/** Scoring runs after the ball is stored and published, so it never delays the feed. A failure waits for the next ball. */
const score = () => scorer.sweep().catch((error: unknown) => console.error('Scoring failed', error));
await score(); // overs a previous run left unscored

const stop = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stop.abort());

console.log(`Bowling a ball every ${config.tickMs} ms`);
await runForever(
  async () => {
    await worker.tick();
    await score();
  },
  {
    tickMs: config.tickMs,
    now: Date.now,
    sleep: (ms) => sleep(ms, undefined, { signal: stop.signal }).catch(() => {}),
    signal: stop.signal,
  },
);
await publisher?.close();
await store.close();
console.log('Stopped');
