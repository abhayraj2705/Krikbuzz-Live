/**
 * Phase 12: wicket alerts. A wicket sends one push to each browser subscribed to that match; an expired
 * subscription, or one for another match, gets none.
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DEMO_TEAMS, seededRng, simulate } from '@krikbuzz/cricket';
import type { WicketPushMessage } from '@krikbuzz/contracts';
import { type Ball, collections, connect, type Store } from '@krikbuzz/store';
import { ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/server/src/app.ts';
import { MatchWorker } from '../../apps/worker/src/match/match-worker.ts';
import type { PushResult, PushSubscriptionInfo } from '../../apps/worker/src/push/web-push.ts';
import { createWicketPush } from '../../apps/worker/src/push/wicket-push.ts';
import { client } from '../http.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';
const PUBLIC_KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const KEYS = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
const endpoint = () => `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;

let store: Store;
let server: Server;
let http: ReturnType<typeof client>;
let noPush: ReturnType<typeof client>;
let base: string;
let worker: MatchWorker;
const matchId = 'demo';

beforeAll(async () => {
  store = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  const rng = seededRng(5);
  worker = new MatchWorker({
    client: store.client,
    db: store.db,
    matchId,
    teams: DEMO_TEAMS,
    simulate: (s) => simulate(s, rng),
    now: Date.now,
    log: () => {},
  });
  await worker.tick();
  const listen = async (vapidPublicKey: string | null) => {
    const s = createApp({ db: store.db, jwtSecret: 'x'.repeat(32), now: Date.now, vapidPublicKey }).listen(0, '127.0.0.1');
    await new Promise((resolve) => s.once('listening', resolve));
    return s;
  };
  server = await listen(PUBLIC_KEY);
  const off = await listen(null);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  http = client(base);
  noPush = client(`http://127.0.0.1:${(off.address() as AddressInfo).port}`);
  afterAll(() => void off.close());
});

afterAll(async () => {
  server?.close();
  await store?.db.dropDatabase();
  await store?.close();
});

async function fan() {
  const reply = await http('POST', '/api/auth/signup', { email: `${randomUUID()}@example.com`, password: 'secret12', name: 'Alert Fan' });
  return reply.body.token;
}

/** DELETE answers 204 with no body, which the JSON client cannot read. */
const unsubscribe = async (token: string, endpointUrl: string) =>
  (
    await fetch(`${base}/api/matches/${matchId}/push`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ endpoint: endpointUrl }),
    })
  ).status;

const subscribe = (token: string | undefined, sub: unknown, via = http) => via('POST', `/api/matches/${matchId}/push`, { subscription: sub }, token);

describe('subscribing (API)', () => {
  it('gives the key browsers subscribe with', async () => {
    expect((await http('GET', '/api/push/key')).body).toEqual({ publicKey: PUBLIC_KEY });
    expect((await noPush('GET', '/api/push/key')).body).toEqual({ publicKey: null });
  });

  it('turns alerts on for the current match, for fans only', async () => {
    const sub = { endpoint: endpoint(), keys: KEYS };
    expect((await subscribe(undefined, sub)).status).toBe(401);
    const token = await fan();
    const reply = await subscribe(token, sub);
    expect(reply.status).toBe(201);
    const loop = (await collections(store.db).matches.findOne({ _id: matchId }))!.loop;
    expect(reply.body).toMatchObject({ matchId, loop });
    expect((await subscribe(token, sub)).status).toBe(201); // again: still one
    expect(await collections(store.db).pushSubscriptions.countDocuments({ endpoint: sub.endpoint })).toBe(1);
  });

  it('refuses an endpoint that is not a browser push service, a bad key, an unknown match, or a server without keys', async () => {
    const token = await fan();
    expect((await subscribe(token, { endpoint: 'https://mongo:27017/x', keys: KEYS })).status).toBe(400);
    expect((await subscribe(token, { endpoint: 'http://fcm.googleapis.com/fcm/send/x', keys: KEYS })).status).toBe(400);
    expect((await subscribe(token, { endpoint: endpoint(), keys: { ...KEYS, auth: 'short' } })).status).toBe(400);
    expect((await http('POST', '/api/matches/nope/push', { subscription: { endpoint: endpoint(), keys: KEYS } }, token)).status).toBe(404);
    const off = await subscribe(token, { endpoint: endpoint(), keys: KEYS }, noPush);
    expect(off.status).toBe(503);
    expect(off.body.error.code).toBe('PUSH_UNAVAILABLE');
  });

  it('caps the browsers one fan may subscribe, and lets them turn one off', async () => {
    const token = await fan();
    const subs = Array.from({ length: 6 }, () => ({ endpoint: endpoint(), keys: KEYS }));
    const statuses = [];
    for (const sub of subs) statuses.push((await subscribe(token, sub)).status);
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
    // Only its own fan can turn it off.
    expect(await unsubscribe(await fan(), subs[0]!.endpoint)).toBe(204);
    expect(await collections(store.db).pushSubscriptions.countDocuments({ endpoint: subs[0]!.endpoint })).toBe(1);
    expect(await unsubscribe(token, subs[0]!.endpoint)).toBe(204);
    expect(await collections(store.db).pushSubscriptions.countDocuments({ endpoint: subs[0]!.endpoint })).toBe(0);
    expect((await subscribe(token, subs[5])).status).toBe(201);
  });
});

describe('sending (worker)', () => {
  /** A fake push service: records what it was sent, and answers as told for each endpoint. */
  function pushService(answers: Record<string, PushResult> = {}) {
    const sent: { endpoint: string; message: WicketPushMessage }[] = [];
    const send = (sub: PushSubscriptionInfo, message: object): Promise<PushResult> => {
      sent.push({ endpoint: sub.endpoint, message: message as WicketPushMessage });
      return Promise.resolve(answers[sub.endpoint] ?? 'sent');
    };
    return { sent, send };
  }

  async function addSubscription(loop: number, over: { loop?: number; expiresAt?: Date } = {}) {
    const doc = {
      _id: new ObjectId(),
      userId: new ObjectId(),
      matchId,
      loop,
      endpoint: endpoint(),
      keys: KEYS,
      lastWicketSeq: 0,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      ...over,
    };
    await collections(store.db).pushSubscriptions.insertOne(doc);
    return doc;
  }

  /** Bowls until a wicket falls, and gives that ball. */
  async function nextWicket(): Promise<Ball> {
    for (let i = 0; i < 500; i++) {
      const ball = await worker.tick();
      if (ball?.wicket) return ball;
    }
    throw new Error('No wicket in 500 balls');
  }

  it('sends one push per wicket to each current subscription, and none to an expired one', async () => {
    await collections(store.db).pushSubscriptions.deleteMany({});
    const wicket = await nextWicket();
    const current = await addSubscription(wicket.loop);
    const lastMatch = await addSubscription(wicket.loop, { loop: wicket.loop - 1 });
    const timedOut = await addSubscription(wicket.loop, { expiresAt: new Date(Date.now() - 1000) });
    const service = pushService();
    const alerts = createWicketPush({ db: store.db, send: service.send, now: Date.now, log: () => {} });

    expect(await alerts.notify(wicket, DEMO_TEAMS)).toBe(1);
    expect(service.sent.map((s) => s.endpoint)).toEqual([current.endpoint]);
    expect(service.sent.map((s) => s.endpoint)).not.toContain(lastMatch.endpoint);
    expect(service.sent.map((s) => s.endpoint)).not.toContain(timedOut.endpoint);

    // The same wicket again, as after a crash and retry: no second push.
    expect(await alerts.notify(wicket, DEMO_TEAMS)).toBe(0);
    expect(service.sent).toHaveLength(1);

    const { message } = service.sent[0]!;
    const outName = DEMO_TEAMS.flatMap((t) => t.players).find((p) => p.id === wicket.wicket!.playerOutId)!.name;
    const battingSide = DEMO_TEAMS.find((t) => t.players.some((p) => p.id === wicket.strikerId))!.shortName;
    expect(message.title).toBe(`Wicket! ${battingSide} ${wicket.score.runs}/${wicket.score.wickets}`);
    expect(message.body).toContain(outName);
    expect(message.body).toContain(`(${wicket.score.overs} overs)`);
    expect(message).toMatchObject({ tag: `wicket-${matchId}`, url: `/match/${matchId}` });
  });

  it('sends nothing for a ball that is not a wicket', async () => {
    await collections(store.db).pushSubscriptions.deleteMany({});
    let ball: Ball | null = null;
    while (!ball || ball.wicket) ball = await worker.tick();
    await addSubscription(ball.loop);
    const service = pushService();
    const alerts = createWicketPush({ db: store.db, send: service.send, now: Date.now, log: () => {} });
    expect(await alerts.notify(ball, DEMO_TEAMS)).toBe(0);
    expect(service.sent).toHaveLength(0);
  });

  it('deletes a subscription the push service has forgotten', async () => {
    await collections(store.db).pushSubscriptions.deleteMany({});
    const wicket = await nextWicket();
    const gone = await addSubscription(wicket.loop);
    const kept = await addSubscription(wicket.loop);
    const service = pushService({ [gone.endpoint]: 'gone' });
    const alerts = createWicketPush({ db: store.db, send: service.send, now: Date.now, log: () => {} });
    await alerts.notify(wicket, DEMO_TEAMS);
    const left = await collections(store.db).pushSubscriptions.find({}).toArray();
    expect(left.map((s) => s.endpoint)).toEqual([kept.endpoint]);
  });
});
