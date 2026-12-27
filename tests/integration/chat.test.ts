import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createModerator, type LlmClient, LlmError } from '@krikbuzz/ai';
import { DEMO_TEAMS } from '@krikbuzz/cricket';
import type { AuthReply, ChatListReply, ChatPostReply } from '@krikbuzz/contracts';
import { collections } from '@krikbuzz/store';
import { ObjectId } from 'mongodb';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/server/src/app.ts';
import { connect, type Database } from '../../apps/server/src/db/connect.ts';
import { createChatRechecker } from '../../apps/server/src/modules/chat/chat.service.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';

let database: Database;
let base: string;
let server: Server;
let now = Date.now();

/** The AI as the test wants it: it says allow or block, or fails. */
let ai: 'allow' | 'block' | 'down' = 'allow';
const llm: LlmClient = {
  provider: 'deepseek',
  model: 'fake',
  complete: () => (ai === 'down' ? Promise.reject(new LlmError('timeout', 'took over 1500 ms')) : Promise.resolve(`{"verdict":"${ai}"}`)),
};
const moderator = createModerator({ llm, now: () => now });
const sent: { matchId: string; message: Record<string, unknown> }[] = [];
const broadcast = (matchId: string, json: string) => sent.push({ matchId, message: JSON.parse(json) as Record<string, unknown> });

beforeAll(async () => {
  database = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  const app = createApp({ db: database.db, jwtSecret: 'x'.repeat(32), now: () => now, moderator, broadcast });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server?.close();
  await database?.db.dropDatabase();
  await database?.close();
});
beforeEach(() => {
  ai = 'allow';
  sent.length = 0;
  now += 60_000; // every test starts with a fresh rate limit
});

async function call<T>(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as T & { error: { code: string; message: string } } };
}

async function newFan(name = 'Asha') {
  const { body } = await call<AuthReply>('POST', '/api/auth/signup', { email: `${randomUUID()}@example.com`, password: 'password123', name });
  return body.token;
}

async function newMatch() {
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
  return matchId;
}

const post = (matchId: string, text: unknown, token?: string) => call<ChatPostReply>('POST', `/api/matches/${matchId}/chat`, { text }, token);
const list = async (matchId: string) => (await call<ChatListReply>('GET', `/api/matches/${matchId}/chat`)).body.messages;

describe('POST /api/matches/:id/chat', () => {
  it('posts a message, stores it and sends it to the match', async () => {
    const matchId = await newMatch();
    const token = await newFan('Ravi');
    const { status, body } = await post(matchId, '  What a   catch!  ', token);
    expect(status).toBe(201);
    expect(body.message).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{24}$/) as string,
      matchId,
      userId: expect.any(String) as string,
      name: 'Ravi',
      text: 'What a catch!',
      createdAt: new Date(now).toISOString(),
    });
    expect(sent).toEqual([{ matchId, message: { type: 'chat', message: body.message } }]);
    expect(await list(matchId)).toEqual([body.message]);
    const stored = await collections(database.db).messages.findOne({ matchId });
    expect(stored).toMatchObject({ status: 'visible', expiresAt: new Date(now + 86_400_000) });
    expect(stored).not.toHaveProperty('check');
  });

  it('is for signed-in fans, and checks the text', async () => {
    const matchId = await newMatch();
    expect((await post(matchId, 'hello')).status).toBe(401);
    const token = await newFan();
    for (const text of ['', '   ', '\n\t', 'x'.repeat(281), 42, null]) {
      const { status, body } = await post(matchId, text, token);
      expect(status).toBe(400);
      expect(body.error.code).toBe('INVALID_INPUT');
    }
    expect(sent).toEqual([]);
  });

  it('404s an unknown match, for posting and reading', async () => {
    const token = await newFan();
    expect((await post('nope', 'hello', token)).status).toBe(404);
    expect((await call('GET', '/api/matches/nope/chat')).status).toBe(404);
  });

  it('allows 5 messages in any 10 seconds per fan; the sixth gets 429', async () => {
    const matchId = await newMatch();
    const token = await newFan();
    for (let i = 0; i < 5; i++) expect((await post(matchId, `message ${i}`, token)).status).toBe(201);
    const sixth = await post(matchId, 'one more', token);
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('TOO_MANY_MESSAGES');
    expect((await post(matchId, 'hi', await newFan())).status).toBe(201);
    now += 9_000;
    expect((await post(matchId, 'still too soon', token)).status).toBe(429);
    now += 1_000;
    expect((await post(matchId, 'now it goes', token)).status).toBe(201);
  });

  it('counts a blocked message against the limit too', async () => {
    const matchId = await newMatch();
    const token = await newFan();
    for (let i = 0; i < 5; i++) expect((await post(matchId, 'fuck off', token)).status).toBe(422);
    expect((await post(matchId, 'sorry', token)).status).toBe(429);
  });

  it('blocks a listed word with 422, even with the AI down, and stores and sends nothing', async () => {
    const matchId = await newMatch();
    const token = await newFan();
    ai = 'down';
    const { status, body } = await post(matchId, 'chutiya umpire', token);
    expect(status).toBe(422);
    expect(body.error.code).toBe('MESSAGE_BLOCKED');
    expect(sent).toEqual([]);
    expect(await collections(database.db).messages.countDocuments({ matchId })).toBe(0);
  });

  it('lets "Gandhi" and "death overs" through, with the AI down', async () => {
    const matchId = await newMatch();
    const token = await newFan();
    ai = 'down';
    expect((await post(matchId, 'Gandhi Nagar is loud tonight', token)).status).toBe(201);
    expect((await post(matchId, 'The death overs will decide it', token)).status).toBe(201);
  });

  it('blocks what the AI flags, and posts what it clears', async () => {
    const matchId = await newMatch();
    const token = await newFan();
    ai = 'block';
    const flagged = await post(matchId, 'go back where you came from', token);
    expect(flagged.status).toBe(422);
    expect(flagged.body.error.code).toBe('MESSAGE_BLOCKED');
    ai = 'allow';
    expect((await post(matchId, 'that was a stupid shot', token)).status).toBe(201);
  });

  it('on an AI timeout, turns a borderline message away with "please rephrase"', async () => {
    const matchId = await newMatch();
    ai = 'down';
    const { status, body } = await post(matchId, 'you idiot', await newFan());
    expect(status).toBe(422);
    expect(body.error).toEqual({ code: 'MESSAGE_UNCHECKED', message: expect.stringMatching(/rephrase/) as string });
  });

  it('on an AI timeout, posts anything else and marks it for a recheck', async () => {
    const matchId = await newMatch();
    ai = 'down';
    const { status, body } = await post(matchId, 'great over that', await newFan());
    expect(status).toBe(201);
    const stored = await collections(database.db).messages.findOne({ matchId });
    expect(stored).toMatchObject({ text: 'great over that', status: 'visible', check: 'pending' });
    expect(sent.map((s) => s.message.type)).toEqual(['chat']);
    expect(await list(matchId)).toEqual([body.message]);
  });
});

describe('POST /api/matches/:id/cheers', () => {
  const cheer = (matchId: string, body: unknown, token?: string) => call('POST', `/api/matches/${matchId}/cheers`, body, token);

  it('sends a cheer to that match only, and stores nothing', async () => {
    const matchId = await newMatch();
    expect((await cheer(matchId, { cheer: '🔥' }, await newFan())).status).toBe(202);
    expect(sent).toEqual([{ matchId, message: { type: 'cheer', matchId, cheer: '🔥' } }]);
    expect(await collections(database.db).messages.countDocuments({ matchId })).toBe(0);
  });

  it('is for signed-in fans, for a match that exists, and only takes the listed cheers', async () => {
    const matchId = await newMatch();
    const token = await newFan();
    expect((await cheer(matchId, { cheer: '🔥' })).status).toBe(401);
    expect((await cheer(matchId, { cheer: 'anything' }, token)).status).toBe(400);
    expect((await cheer('nope', { cheer: '🔥' }, token)).status).toBe(404);
    expect(sent).toEqual([]);
  });

  it('allows 10 in any 10 seconds, apart from the message limit', async () => {
    const matchId = await newMatch();
    const token = await newFan();
    for (let i = 0; i < 10; i++) expect((await cheer(matchId, { cheer: '👏' }, token)).status).toBe(202);
    const next = await cheer(matchId, { cheer: '👏' }, token);
    expect(next.status).toBe(429);
    expect(next.body.error.code).toBe('TOO_MANY_CHEERS');
    expect((await post(matchId, 'still talking', token)).status).toBe(201);
  });
});

describe('GET /api/matches/:id/chat', () => {
  it('lists the newest 50 visible messages, oldest first, to anyone', async () => {
    const matchId = await newMatch();
    const { messages } = collections(database.db);
    // Inserted one by one, so their ids are in time order like real posts.
    const docs = Array.from({ length: 55 }, (_, i) => ({
      _id: new ObjectId(),
      matchId,
      userId: new ObjectId(),
      name: 'Asha',
      text: `message ${i}`,
      status: i === 54 ? ('retracted' as const) : ('visible' as const),
      createdAt: new Date(now + i),
      expiresAt: new Date(now + 86_400_000),
    }));
    for (const doc of docs) await messages.insertOne(doc);
    const shown = await list(matchId);
    expect(shown).toHaveLength(50);
    expect(shown[0]!.text).toBe('message 4');
    expect(shown.at(-1)!.text).toBe('message 53');
  });
});

describe('the recheck', () => {
  async function pendingMessage(text = 'nice one') {
    const matchId = await newMatch();
    ai = 'down';
    const { body } = await post(matchId, text, await newFan());
    sent.length = 0;
    return { matchId, id: body.message.id };
  }
  const rechecker = () => createChatRechecker(database.db, { moderator, broadcast });

  it('retracts a message the AI flags later, tells the match, and drops it from the list', async () => {
    const { matchId, id } = await pendingMessage();
    ai = 'block';
    await rechecker().sweep();
    // The sweep covers every match: other tests' pending messages are rechecked too.
    const here = () => sent.filter((s) => s.matchId === matchId);
    expect(here()).toEqual([{ matchId, message: { type: 'chat_retracted', matchId, id } }]);
    expect(await list(matchId)).toEqual([]);
    const stored = await collections(database.db).messages.findOne({ matchId });
    expect(stored).toMatchObject({ status: 'retracted' });
    expect(stored).not.toHaveProperty('check');
    // A second sweep, or another server's, finds nothing left to do.
    await rechecker().sweep();
    expect(here()).toHaveLength(1);
  });

  it('clears a message the AI allows later', async () => {
    const { matchId } = await pendingMessage();
    ai = 'allow';
    await rechecker().sweep();
    expect(sent.filter((s) => s.matchId === matchId)).toEqual([]);
    const stored = await collections(database.db).messages.findOne({ matchId });
    expect(stored).toMatchObject({ status: 'visible' });
    expect(stored).not.toHaveProperty('check');
  });

  it('gives up after three rechecks with no answer, and leaves the message up', async () => {
    const { matchId } = await pendingMessage();
    const { messages } = collections(database.db);
    await rechecker().sweep();
    await rechecker().sweep();
    expect(await messages.findOne({ matchId })).toMatchObject({ check: 'pending', checkAttempts: 2 });
    await rechecker().sweep();
    const stored = await messages.findOne({ matchId });
    expect(stored).toMatchObject({ status: 'visible' });
    expect(stored).not.toHaveProperty('check');
    expect(stored).not.toHaveProperty('checkAttempts');
  });
});
