import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createModerator } from '@krikbuzz/ai';
import { DEMO_TEAMS, seededRng, simulate } from '@krikbuzz/cricket';
import type { AdminChatReply, AdminOverview, AuthReply, ChatPostReply, RetractReply, SimulateReply } from '@krikbuzz/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/server/src/app.ts';
import { connect, type Database } from '../../apps/server/src/db/connect.ts';
import { createUserRepository } from '../../apps/server/src/modules/users/user.repository.ts';
import { MatchWorker } from '../../apps/worker/src/match/match-worker.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';

let database: Database;
let server: Server;
let base: string;
let adminToken: string;
let fanToken: string;
const sent: { matchId: string; message: unknown }[] = [];

async function call<T>(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as T & { error: { code: string } } };
}

beforeAll(async () => {
  database = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  const app = createApp({
    db: database.db,
    jwtSecret: 'x'.repeat(32),
    now: Date.now,
    moderator: createModerator({ llm: null }),
    broadcast: (matchId, json) => sent.push({ matchId, message: JSON.parse(json) }),
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const rng = seededRng(4);
  const worker = new MatchWorker({
    client: database.client,
    db: database.db,
    matchId: 'demo',
    teams: DEMO_TEAMS,
    simulate: (s) => simulate(s, rng),
    now: Date.now,
    log: () => {},
  });
  for (let i = 0; i < 9; i++) await worker.tick();

  await createUserRepository(database.db).upsertAdmin({ email: 'admin@example.com', password: 'adminpass', name: 'Admin' });
  adminToken = (await call<AuthReply>('POST', '/api/auth/login', undefined, { email: 'admin@example.com', password: 'adminpass' })).body.token;
  fanToken = (
    await call<AuthReply>('POST', '/api/auth/signup', undefined, { email: `${randomUUID()}@example.com`, password: 'password123', name: 'Ravi' })
  ).body.token;
});
afterAll(async () => {
  server?.close();
  await database?.db.dropDatabase();
  await database?.close();
});

describe('the admin API', () => {
  it.each([
    ['GET', '/api/admin/overview'],
    ['GET', '/api/admin/matches/demo/chat'],
    ['POST', '/api/admin/chat/0123456789abcdef01234567/retract'],
  ])('%s %s is 401 without a token and 403 for a fan', async (method, path) => {
    expect((await call(method, path)).status).toBe(401);
    const fan = await call(method, path, fanToken);
    expect(fan.status).toBe(403);
    expect(fan.body.error.code).toBe('ADMIN_ONLY');
  });

  it('gives an overview of the match, AI use, chat and users', async () => {
    const { status, body } = await call<AdminOverview>('GET', '/api/admin/overview', adminToken);
    expect(status).toBe(200);
    expect(body.match).toMatchObject({ id: 'demo', lastSeq: 9, innings: 1, complete: false, lastBallAt: expect.any(String) as string });
    expect(body.match!.score).toMatchObject({ overs: '1.3' });
    expect(body.ai).toEqual({
      provider: null,
      model: null,
      ask: { used: 0, cap: 20_000 },
      moderation: { used: 0, cap: 20_000 },
      ballsToday: 9,
      liveLinesToday: 0,
    });
    expect(body.users).toEqual({ fans: 1, admins: 1 });
  });

  it('lists chat with removed messages, and removes a message for everyone, once', async () => {
    const posted = await call<ChatPostReply>('POST', '/api/matches/demo/chat', fanToken, { text: 'Spam spam spam' });
    expect(posted.status).toBe(201);
    const { id } = posted.body.message;
    sent.length = 0;

    const first = await call<RetractReply>('POST', `/api/admin/chat/${id}/retract`, adminToken);
    expect(first).toEqual({ status: 200, body: { id, removed: true } });
    expect(sent).toEqual([{ matchId: 'demo', message: { type: 'chat_retracted', matchId: 'demo', id } }]);
    expect((await call('GET', '/api/matches/demo/chat')).body).toEqual({ messages: [] });

    const again = await call<RetractReply>('POST', `/api/admin/chat/${id}/retract`, adminToken);
    expect(again.body).toEqual({ id, removed: false });
    expect(sent).toHaveLength(1);

    const { body } = await call<AdminChatReply>('GET', '/api/admin/matches/demo/chat', adminToken);
    expect(body.messages).toEqual([expect.objectContaining({ id, text: 'Spam spam spam', status: 'retracted', awaitingRecheck: false })]);
    const overview = await call<AdminOverview>('GET', '/api/admin/overview', adminToken);
    expect(overview.body.chat).toEqual({ posted: 1, awaitingRecheck: 0, removed: 1 });
  });

  it('404s an unknown message or match', async () => {
    expect((await call('POST', '/api/admin/chat/0123456789abcdef01234567/retract', adminToken)).status).toBe(404);
    expect((await call('POST', '/api/admin/chat/not-an-id/retract', adminToken)).status).toBe(404);
    expect((await call('GET', '/api/admin/matches/nope/chat', adminToken)).status).toBe(404);
  });

  it('simulate answers an admin', async () => {
    const { status, body } = await call<SimulateReply>('POST', '/api/matches/demo/simulate', adminToken);
    expect(status).toBe(200);
    expect(body).toEqual({ matchId: 'demo', status: 'already running' });
  });
});
