import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { LlmClient } from '@krikbuzz/ai';
import { DEMO_TEAMS, seededRng, simulate } from '@krikbuzz/cricket';
import type { AskReply, AuthReply } from '@krikbuzz/contracts';
import { collections } from '@krikbuzz/store';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/server/src/app.ts';
import { connect, type Database } from '../../apps/server/src/db/connect.ts';
import { MatchWorker } from '../../apps/worker/src/match/match-worker.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';

let database: Database;
const servers: Server[] = [];
let now = Date.now();

async function listen(llm: LlmClient | null) {
  const app = createApp({ db: database.db, jwtSecret: 'x'.repeat(32), now: () => now, llm });
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

let base: string;
beforeAll(async () => {
  database = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  base = await listen(null);
});
afterAll(async () => {
  for (const server of servers) server.close();
  await database?.db.dropDatabase();
  await database?.close();
});

async function call<T>(url: string, method: string, body?: unknown, token?: string) {
  const res = await fetch(url, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as T & { error: { code: string } } };
}

async function newFan() {
  const { body } = await call<AuthReply>(`${base}/api/auth/signup`, 'POST', {
    email: `${randomUUID()}@example.com`,
    password: 'password123',
    name: 'Asha',
  });
  return body.token;
}

async function startMatch(balls: number) {
  const matchId = `m-${randomUUID().slice(0, 8)}`;
  const rng = seededRng(9);
  const worker = new MatchWorker({
    client: database.client,
    db: database.db,
    matchId,
    teams: DEMO_TEAMS,
    simulate: (s) => simulate(s, rng),
    now: Date.now,
    log: () => {},
  });
  for (let i = 0; i < balls; i++) await worker.tick();
  return { matchId, worker };
}

const ask = (url: string, matchId: string, question: unknown, token?: string) =>
  call<AskReply>(`${url}/api/matches/${matchId}/ask`, 'POST', { question }, token);

describe('POST /api/matches/:id/ask', () => {
  it('answers from the stored match, as of its last ball', async () => {
    const { matchId } = await startMatch(20);
    const token = await newFan();
    const { status, body } = await ask(base, matchId, "What's the score?", token);
    const match = await collections(database.db).matches.findOne({ _id: matchId });
    const inn = match!.state!.innings[0]!;
    expect(status).toBe(200);
    expect(body).toEqual({
      answer: `Mumbai Monsoons are ${inn.runs}/${inn.wickets} after ${Math.floor(inn.legalBalls / 6)}.${inn.legalBalls % 6} overs.`,
      refused: false,
      asOfSeq: 20,
      asOfOver: `${Math.floor(inn.legalBalls / 6)}.${inn.legalBalls % 6}`,
      via: 'keywords',
    });
  });

  it('reads recent balls only from the current loop, up to the last committed ball', async () => {
    const { matchId } = await startMatch(8);
    const token = await newFan();
    const { body } = await ask(base, matchId, 'last 36 balls', token);
    expect(body.answer).toMatch(/^The last 8 balls, oldest first: 0\.1 /);
  });

  it('ignores a ball stored after the match was read, so the answer matches the state', async () => {
    const { matchId } = await startMatch(6);
    const { balls } = collections(database.db);
    // As if the worker stored ball 7 between Ask's two reads: the match still says lastSeq 6.
    const sixth = (await balls.findOne({ matchId, seq: 6 }))!;
    const { _id, ...rest } = sixth;
    void _id;
    await balls.insertOne({ ...rest, seq: 7, overText: '1.1' });
    const { body } = await ask(base, matchId, 'last 36 balls', await newFan());
    expect(body.asOfSeq).toBe(6);
    expect(body.answer).toMatch(/^The last 6 balls/);
  });

  it('refuses unknown players and off-topic questions with a 200', async () => {
    const { matchId } = await startMatch(5);
    const token = await newFan();
    expect((await ask(base, matchId, 'Who will win?', token)).body).toMatchObject({ refused: true, reason: 'unsupported' });
    const fake: LlmClient = {
      provider: 'deepseek',
      model: 'fake',
      complete: () => Promise.resolve('{"intents":[{"intent":"batter_stats","player":"Tendulkar"}]}'),
    };
    const withModel = await listen(fake);
    const { status, body } = await ask(withModel, matchId, 'How is Tendulkar doing?', token);
    expect(status).toBe(200);
    expect(body).toMatchObject({ refused: true, reason: 'unknown_player', via: 'ai' });
  });

  it('falls back to keywords when the model fails', async () => {
    const { matchId } = await startMatch(5);
    const token = await newFan();
    const broken: LlmClient = { provider: 'openrouter', model: 'fake', complete: () => Promise.reject(new Error('down')) };
    const { body } = await ask(await listen(broken), matchId, 'Who is the top scorer?', token);
    expect(body).toMatchObject({ refused: false, via: 'keywords' });
    expect(body.answer).toMatch(/^Top scorer in the first innings|^Nobody has scored/);
  });

  it('is for signed-in fans only', async () => {
    const { matchId } = await startMatch(1);
    expect((await ask(base, matchId, 'score?')).status).toBe(401);
  });

  it('checks the question', async () => {
    const { matchId } = await startMatch(1);
    const token = await newFan();
    for (const question of ['', '   ', 'x'.repeat(301), 42]) {
      const { status, body } = await ask(base, matchId, question, token);
      expect(status).toBe(400);
      expect(body.error.code).toBe('INVALID_INPUT');
    }
  });

  it('404s an unknown match, and says a match with no balls yet has nothing to answer', async () => {
    const token = await newFan();
    expect((await ask(base, 'nope', 'score?', token)).status).toBe(404);
    const matchId = `m-${randomUUID().slice(0, 8)}`;
    await collections(database.db).matches.insertOne({
      _id: matchId,
      teams: DEMO_TEAMS,
      status: 'live',
      loop: 0,
      lastSeq: 0,
      loopStarts: [],
      state: null,
      stateVersion: 1,
      createdAt: new Date(),
    });
    expect((await ask(base, matchId, 'score?', token)).body).toMatchObject({ refused: true, reason: 'unavailable', asOfSeq: 0 });
  });

  it(`allows 30 questions a minute per fan`, async () => {
    const { matchId } = await startMatch(1);
    const token = await newFan();
    for (let i = 0; i < 30; i++) expect((await ask(base, matchId, 'score?', token)).status).toBe(200);
    const blocked = await ask(base, matchId, 'score?', token);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_QUESTIONS');
    expect((await ask(base, matchId, 'score?', await newFan())).status).toBe(200);
    now += 60_000;
    expect((await ask(base, matchId, 'score?', token)).status).toBe(200);
  });
});
