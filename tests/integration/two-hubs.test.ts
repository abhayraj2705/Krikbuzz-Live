/**
 * Phase 10: two servers behind one address, as Compose runs them. Each has its own app and hub; they share only
 * MongoDB and Redis. Clients on both must get the same balls, chat and limits as if there were one server.
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DEMO_TEAMS, seededRng, simulate } from '@krikbuzz/cricket';
import { connect, type Store } from '@krikbuzz/store';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../../apps/server/src/app.ts';
import { redisLimits } from '../../apps/server/src/common/redis-rate-limit.ts';
import { mongoBallSource } from '../../apps/server/src/realtime/ball-source.ts';
import { createRealtime, type Realtime } from '../../apps/server/src/realtime/gateway.ts';
import { redisBroadcast } from '../../apps/server/src/realtime/redis-broadcast.ts';
import { subscribeToRedis } from '../../apps/server/src/realtime/redis-subscriber.ts';
import { MatchWorker } from '../../apps/worker/src/match/match-worker.ts';
import { createRedisPublisher } from '../../apps/worker/src/publish/redis-publisher.ts';
import { client } from '../http.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';
const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6380';

const text = (data: WebSocket.RawData) => (Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Uint8Array)).toString();

interface Hub {
  name: string;
  realtime: Realtime;
  server: Server;
  redis: Redis;
  subscription: { close: () => Promise<void> };
  http: ReturnType<typeof client>;
  ws: string;
  stopped: boolean;
}

let store: Store;
let worker: MatchWorker;
let publisher: ReturnType<typeof createRedisPublisher>;
let a: Hub;
let b: Hub;
/** A different match id per run, so the shared Redis never mixes runs. */
const matchId = `two-hubs-${randomUUID().slice(0, 8)}`;

async function startHub(name: string): Promise<Hub> {
  const realtime = createRealtime({ source: mongoBallSource(store.db), now: Date.now });
  const redis = new Redis(REDIS_URL, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  await new Promise((resolve) => redis.once('ready', resolve));
  const server = createApp({
    db: store.db,
    jwtSecret: 'x'.repeat(32),
    now: Date.now,
    broadcast: redisBroadcast(redis, (m, j) => realtime.broadcast(m, j), () => {}),
    limits: redisLimits(redis, Date.now, () => {}),
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  realtime.attach(server);
  const subscription = await subscribeToRedis(REDIS_URL, realtime, () => {});
  const port = (server.address() as AddressInfo).port;
  return { name, realtime, server, redis, subscription, http: client(`http://127.0.0.1:${port}`), ws: `ws://127.0.0.1:${port}/ws`, stopped: false };
}

async function stopHub(hub: Hub) {
  if (hub.stopped) return;
  hub.stopped = true;
  await hub.realtime.close(); // 1012: clients reconnect elsewhere
  await hub.subscription.close();
  await hub.redis.quit();
  await new Promise((resolve) => hub.server.close(resolve));
}

beforeAll(async () => {
  store = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  publisher = createRedisPublisher(REDIS_URL, () => {});
  const rng = seededRng(10);
  worker = new MatchWorker({
    client: store.client,
    db: store.db,
    matchId,
    teams: DEMO_TEAMS,
    simulate: (s) => simulate(s, rng),
    now: Date.now,
    log: () => {},
    publish: publisher.publish,
  });
  await worker.tick(); // the match must exist before a hub serves it
  [a, b] = await Promise.all([startHub('a'), startHub('b')]);
});

afterAll(async () => {
  for (const hub of [a, b]) if (hub) await stopHub(hub);
  await publisher?.close();
  await store?.db.dropDatabase();
  await store?.close();
});

interface Feed {
  ws: WebSocket;
  seqs: number[];
  messages: { type: string; [key: string]: unknown }[];
  closed: Promise<number>;
}

const feeds: Feed[] = [];
afterEach(() => {
  for (const f of feeds.splice(0)) f.ws.terminate();
});

async function watch(hub: Hub, since: number): Promise<Feed> {
  const ws = new WebSocket(`${hub.ws}?matchId=${matchId}&since=${since}`);
  const feed: Feed = { ws, seqs: [], messages: [], closed: new Promise((resolve) => ws.on('close', resolve)) };
  ws.on('message', (data) => {
    const message = JSON.parse(text(data)) as Feed['messages'][number];
    feed.messages.push(message);
    if (message.type === 'ball') feed.seqs.push(message.seq as number);
  });
  feeds.push(feed);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  return feed;
}

const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

async function bowl(n: number) {
  for (let i = 0; i < n; i++) await worker.tick();
}

const lastSeq = async () => (await store.db.collection('matches').findOne({ _id: matchId as never }))!.lastSeq as number;

async function signup(hub: Hub) {
  const reply = await hub.http('POST', '/api/auth/signup', { email: `${randomUUID()}@example.com`, password: 'secret12', name: 'Two Hubs' });
  return reply.body.token;
}

describe('two hubs (phase 10)', () => {
  it('give clients on each the same seq list, in order, with no gaps', async () => {
    const onA = await watch(a, 0);
    const onB = await watch(b, 0);
    await bowl(30);
    const head = await lastSeq();
    await until(() => onA.seqs.at(-1) === head && onB.seqs.at(-1) === head);

    expect(onA.seqs).toEqual(onB.seqs);
    expect(onA.seqs).toEqual(Array.from({ length: head }, (_, i) => i + 1));
  });

  it('send chat posted to one hub to fans on both', async () => {
    const onA = await watch(a, await lastSeq());
    const onB = await watch(b, await lastSeq());
    const token = await signup(a);
    const posted = await a.http('POST', `/api/matches/${matchId}/chat`, { text: 'Hello from hub A' }, token);
    expect(posted.status).toBe(201);

    const chatOn = (f: Feed) => f.messages.filter((m) => m.type === 'chat').map((m) => (m.message as { text: string }).text);
    await until(() => chatOn(onA).length > 0 && chatOn(onB).length > 0);
    expect(chatOn(onA)).toEqual(['Hello from hub A']);
    expect(chatOn(onB)).toEqual(['Hello from hub A']); // once each, not twice on A
  });

  it('count a fan once across both hubs: the sixth message in 10 s gets 429 wherever it lands', async () => {
    const token = await signup(a);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const hub = i % 2 === 0 ? a : b; // as Caddy's round robin would
      statuses.push((await hub.http('POST', `/api/matches/${matchId}/chat`, { text: `Message ${i}` }, token)).status);
    }
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it('lose no balls when one hub stops: its clients reconnect to the other from their last seq', async () => {
    const steady = await watch(b, 0);
    const moving = await watch(a, 0);
    await bowl(5);
    let head = await lastSeq();
    await until(() => moving.seqs.at(-1) === head && steady.seqs.at(-1) === head);

    const stopping = stopHub(a);
    expect(await moving.closed).toBe(1012);
    await stopping;
    await bowl(5); // bowled while the client has no connection
    const resumed = await watch(b, moving.seqs.at(-1)!);
    await bowl(3);
    head = await lastSeq();
    await until(() => resumed.seqs.at(-1) === head && steady.seqs.at(-1) === head);

    expect([...moving.seqs, ...resumed.seqs]).toEqual(steady.seqs);
  });
});

it('limits fall back to each server alone while Redis is unreachable, instead of failing', async () => {
  const dead = new Redis('redis://127.0.0.1:1', { enableOfflineQueue: false, maxRetriesPerRequest: 0, lazyConnect: true, retryStrategy: () => null });
  const logs: string[] = [];
  const limit = redisLimits(dead, Date.now, (m) => logs.push(m))({ name: 'chat', max: 2, windowMs: 10_000 });
  expect([await limit.take('u'), await limit.take('u'), await limit.take('u')]).toEqual([true, true, false]);
  expect(logs).toHaveLength(1);
  dead.disconnect();
});
