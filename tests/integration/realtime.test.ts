import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DEMO_TEAMS, seededRng, simulate } from '@krikbuzz/cricket';
import { type Ball, connect, type Store } from '@krikbuzz/store';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

/** WebSocket data arrives as a Buffer, an ArrayBuffer or a list of Buffers. */
const text = (data: WebSocket.RawData) => (Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Uint8Array)).toString();
import { createApp } from '../../apps/server/src/app.ts';
import { mongoBallSource } from '../../apps/server/src/realtime/ball-source.ts';
import { createRealtime, type Realtime } from '../../apps/server/src/realtime/gateway.ts';
import { subscribeToBalls } from '../../apps/server/src/realtime/redis-subscriber.ts';
import { MatchWorker } from '../../apps/worker/src/match/match-worker.ts';
import { createRedisPublisher } from '../../apps/worker/src/publish/redis-publisher.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';
const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6380';

let store: Store;
let server: Server;
let realtime: Realtime;
let wsBase: string;
/** What the worker's publish does. Tests swap it to drop messages or use real Redis. */
let publish: (ball: Ball) => void;
let worker: MatchWorker;

beforeAll(async () => {
  store = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  const rng = seededRng(9);
  worker = new MatchWorker({
    client: store.client,
    db: store.db,
    matchId: 'demo',
    teams: DEMO_TEAMS,
    simulate: (s) => simulate(s, rng),
    now: Date.now,
    log: () => {},
    publish: (ball) => publish(ball),
  });
  publish = () => {};
  await worker.tick(); // the match must exist before the hub starts

  realtime = createRealtime({ source: mongoBallSource(store.db), now: Date.now });
  server = createApp({ db: store.db, jwtSecret: 'x'.repeat(32), now: Date.now }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  realtime.attach(server);
  wsBase = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`;
});

afterAll(async () => {
  await realtime?.close();
  server?.close();
  await store?.db.dropDatabase();
  await store?.close();
});

/** Publishing straight to the hub, as Redis would. */
const direct = (ball: Ball) => realtime.onPublished(ball.matchId, JSON.stringify(ball));

interface Message {
  type: string;
  seq?: number;
  [key: string]: unknown;
}

const sockets: WebSocket[] = [];
afterEach(() => {
  for (const ws of sockets.splice(0)) ws.terminate();
  publish = () => {};
});

function open(query: string) {
  const ws = new WebSocket(`${wsBase}?${query}`);
  sockets.push(ws);
  const messages: Message[] = [];
  ws.on('message', (data) => messages.push(JSON.parse(text(data)) as Message));
  const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const seqs = () => messages.filter((m) => m.type === 'ball').map((m) => m.seq!);
  return { ws, messages, closed, opened, seqs };
}

async function bowl(n: number): Promise<Ball[]> {
  const balls: Ball[] = [];
  while (balls.length < n) {
    const ball = await worker.tick();
    if (ball) balls.push(ball);
  }
  return balls;
}

const until = async (check: () => boolean, ms = 1500) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const contiguous = (seqs: number[]) => seqs.every((s, i) => i === 0 || s === seqs[i - 1]! + 1);

describe('connecting', () => {
  it('since=0 replays the window in order, then goes live', async () => {
    publish = direct;
    await bowl(3);
    const client = open('matchId=demo&since=0');
    await client.opened;
    await until(() => client.seqs().length >= 4);
    const [next] = await bowl(1);
    await until(() => client.seqs().includes(next!.seq));
    expect(client.seqs()[0]).toBe(1);
    expect(contiguous(client.seqs())).toBe(true);
    expect(client.messages.find((m) => m.type === 'ball')).toMatchObject({ matchId: 'demo', commentary: expect.any(String) });
  });

  it('with no since, sends only new balls', async () => {
    publish = direct;
    const client = open('matchId=demo');
    await client.opened;
    const [ball] = await bowl(1);
    await until(() => client.seqs().length === 1);
    expect(client.seqs()).toEqual([ball!.seq]);
  });

  it.each([
    ['a bad since', 'matchId=demo&since=-1'],
    ['no matchId', 'since=0'],
    ['an unknown match', 'matchId=nope&since=0'],
  ])('closes with 1008 for %s', async (_label, query) => {
    expect(await open(query).closed).toBe(1008);
  });

  it('refuses other paths', async () => {
    const ws = new WebSocket(wsBase.replace('/ws', '/other'));
    sockets.push(ws);
    await expect(new Promise((resolve, reject) => ws.on('open', resolve).on('error', reject))).rejects.toThrow();
  });
});

describe('when Redis loses messages', () => {
  it('still delivers every ball, in order, when every other publish is dropped', async () => {
    let n = 0;
    publish = (ball) => void (n++ % 2 === 0 && direct(ball));
    const client = open('matchId=demo');
    await client.opened;
    const balls = await bowl(6);
    await until(() => client.seqs().length === 6);
    expect(client.seqs()).toEqual(balls.map((b) => b.seq));
  });

  it('delivers within a second with no Redis at all', async () => {
    publish = () => {};
    const client = open('matchId=demo');
    await client.opened;
    const [ball] = await bowl(1);
    const start = Date.now();
    await until(() => client.seqs().length === 1, 1000);
    expect(Date.now() - start).toBeLessThan(1000);
    expect(client.seqs()).toEqual([ball!.seq]);
  });
});

describe('reconnecting', () => {
  it('gets every missed ball, then live ones, with no gaps or repeats', async () => {
    publish = direct;
    const first = open('matchId=demo');
    await first.opened;
    await bowl(2);
    await until(() => first.seqs().length === 2);
    const last = first.seqs().at(-1)!;
    first.ws.close();

    const missed = await bowl(3); // while offline
    const second = open(`matchId=demo&since=${last}`);
    await second.opened;
    const live = await bowl(2);
    await until(() => second.seqs().length === 5);
    expect(second.seqs()).toEqual([...missed, ...live].map((b) => b.seq));
  });

  it('is told to reset when it asks for a seq ahead of the server', async () => {
    const client = open('matchId=demo&since=999999');
    await until(() => client.messages.length === 1);
    expect(client.messages[0]).toMatchObject({ type: 'reset', reason: 'ahead', head: expect.any(Number) });
  });
});

it('gives 50 clients the same balls', async () => {
  publish = direct;
  const clients = Array.from({ length: 50 }, () => open('matchId=demo'));
  await Promise.all(clients.map((c) => c.opened));
  const balls = await bowl(3);
  await until(() => clients.every((c) => c.seqs().length === 3));
  for (const c of clients) expect(c.seqs()).toEqual(balls.map((b) => b.seq));
});

it('carries balls through real Redis', async () => {
  const publisher = createRedisPublisher(REDIS_URL, () => {});
  const subscription = await subscribeToBalls(REDIS_URL, realtime, () => {});
  try {
    publish = publisher.publish;
    const client = open('matchId=demo');
    await client.opened;
    const balls = await bowl(3);
    await until(() => client.seqs().length === 3);
    expect(client.seqs()).toEqual(balls.map((b) => b.seq));
  } finally {
    await subscription.close();
    await publisher.close();
  }
});

it('a publish that fails never stops the worker', async () => {
  const publisher = createRedisPublisher('redis://127.0.0.1:1', () => {}); // nothing listens there
  try {
    publish = publisher.publish;
    expect(await bowl(2)).toHaveLength(2);
  } finally {
    await publisher.close();
  }
});

it('closes every socket with 1012 on shutdown, so clients reconnect', async () => {
  const own = createRealtime({ source: mongoBallSource(store.db), now: Date.now });
  const ownServer = createApp({ db: store.db, jwtSecret: 'x'.repeat(32), now: Date.now }).listen(0, '127.0.0.1');
  await new Promise((resolve) => ownServer.once('listening', resolve));
  own.attach(ownServer);
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${(ownServer.address() as AddressInfo).port}/ws?matchId=demo`);
    sockets.push(ws);
    const closed = new Promise<number>((resolve) => ws.on('close', resolve));
    await new Promise((resolve) => ws.once('open', resolve));
    await until(() => true);
    await new Promise((resolve) => setTimeout(resolve, 50)); // let the hub register the client
    await own.close();
    expect(await closed).toBe(1012);
  } finally {
    ownServer.close();
  }
});
