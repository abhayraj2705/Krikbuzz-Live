import { randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createCommentator, createLlmClient, createSummaryWriter } from '@krikbuzz/ai';
import { type Fixture, FIXTURES, seededRng, simulate } from '@krikbuzz/cricket';
import { connect } from '@krikbuzz/store';
import { createLiveCommentary } from './commentary/live-commentary.ts';
import { loadConfig } from './config/env.ts';
import { MatchWorker } from './match/match-worker.ts';
import { createOverScorer } from './predictions/over-scorer.ts';
import { createPushSender } from './push/web-push.ts';
import { createWicketPush } from './push/wicket-push.ts';
import { createRedisPublisher } from './publish/redis-publisher.ts';
import { runForever } from './scheduler/tick-loop.ts';
import { createInningsSummaries } from './summary/innings-summary.ts';

const config = loadConfig(process.env);
const store = await connect(config.mongoUrl, config.mongoDb);
const publisher = config.redisUrl ? createRedisPublisher(config.redisUrl, (m) => console.error(m)) : null;
if (!publisher) console.warn('REDIS_URL is not set: hubs will find balls by polling MongoDB');
// One client for the worker's AI: live lines for the demo, and every match's innings summaries.
const llm = config.llm && createLlmClient(config.llm);
const live =
  llm && publisher
    ? createLiveCommentary({
        db: store.db,
        commentator: createCommentator({
          llm,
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
const wicketPush = config.push
  ? createWicketPush({
      db: store.db,
      send: createPushSender({ ...config.push, now: Date.now }),
      now: Date.now,
      log: (message, error) => console.error(message, error ?? ''),
    })
  : null;
console.log(wicketPush ? 'Wicket alerts are on' : 'Wicket alerts are off: no VAPID keys');
const stop = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stop.abort());
const pause = (ms: number) => sleep(ms, undefined, { signal: stop.signal }).catch(() => {});

/** One match: its own worker, scorer and clock, so a slow or failing match never holds up another. */
function createMatch({ id, teams }: Fixture) {
  const rng = seededRng(randomInt(2 ** 31));
  // Two AI calls a match, so every match gets AI wording. Without a key, or past a failure, the template.
  const summaries = createInningsSummaries({
    db: store.db,
    writer: createSummaryWriter({ llm, roster: teams.flatMap((t) => t.players.map((p) => p.name)), log: (m) => console.warn(`[${id}] ${m}`) }),
    publish: publisher?.publishEvent,
    now: Date.now,
    log: (message, error) => console.error(`[${id}] ${message}`, error ?? ''),
  });
  // The AI writes for the demo only. Every match would use up the daily cap three times as fast, and leave
  // the demo on bank lines for most of the day.
  const useAi = live && id === 'demo';
  const worker = new MatchWorker({
    client: store.client,
    db: store.db,
    matchId: id,
    teams,
    simulate: (state) => simulate(state, rng),
    now: Date.now,
    log: (message, error) => console.error(`[${id}] ${message}`, error ?? ''),
    publish: publisher?.publish,
    afterBall: (ball, sides) => {
      if (useAi) void live.start(ball, sides);
      summaries.afterBall(ball);
      wicketPush?.afterBall(ball, sides);
    },
  });
  const scorer = createOverScorer({ db: store.db, matchId: id, now: Date.now });
  /** Scoring runs after the ball is stored and published, so it never delays the feed. A failure waits for the next ball. */
  const score = () => scorer.sweep().catch((error: unknown) => console.error(`[${id}] Scoring failed`, error));
  return { id, worker, score, summaries };
}

const matches = FIXTURES.map(createMatch);
// One after another, so matches created now are stored, and so listed, in fixture order.
for (const { id, worker, score, summaries } of matches) {
  await worker.recover().catch((error: unknown) => console.error('Start-up recovery failed; the first tick retries', error));
  await score(); // overs a previous run left unscored
  void summaries.backfill(id); // innings a previous run ended without a summary
}

console.log(`${matches.length} matches, each with a ball every ${config.tickMs} ms`);
await Promise.all(
  matches.map(async ({ worker, score }, i) => {
    await pause((config.tickMs * i) / matches.length); // spread out, so the matches never all bowl at once
    await runForever(
      async () => {
        await worker.tick();
        await score();
      },
      { tickMs: config.tickMs, now: Date.now, sleep: pause, signal: stop.signal },
    );
  }),
);
await publisher?.close();
await store.close();
console.log('Stopped');
