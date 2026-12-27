// Phase 7 exit test: fan chat on a running deployment. Set TARGET_URL.
// It needs no AI key: the listed word is blocked by the word lists alone, and the clean messages pass them.
import { randomUUID } from 'node:crypto';
import type { AuthReply, ChatListReply, ChatPostReply, MatchesReply } from '@krikbuzz/contracts';
import { expect, it } from 'vitest';
import WebSocket from 'ws';

const target = process.env.TARGET_URL?.replace(/\/$/, '');
if (!target) throw new Error('Set TARGET_URL to run the contract tests');
const wsUrl = `${target.replace(/^http/, 'ws')}/ws?matchId=demo`;
/** WebSocket data arrives as a Buffer, an ArrayBuffer or a list of Buffers. */
const textOf = (data: WebSocket.RawData) => (Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Uint8Array)).toString();

async function call<T>(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(target + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as T & { error: { code: string } } };
}

const fan = async () =>
  (
    await call<AuthReply>('POST', '/api/auth/signup', {
      email: `contract-${randomUUID()}@example.com`,
      password: 'password123',
      name: 'Contract fan',
    })
  ).body.token;

const post = (text: unknown, token?: string) => call<ChatPostReply>('POST', '/api/matches/demo/chat', { text }, token);

it('sends a posted message to connected fans within a second, and lists it', async () => {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  const text = `Contract hello ${randomUUID().slice(0, 8)}`;
  const arrived = new Promise<{ id: string; at: number }>((resolve) => {
    ws.on('message', (data) => {
      const message = JSON.parse(textOf(data)) as { type: string; message?: { id: string; text: string } };
      if (message.type === 'chat' && message.message?.text === text) resolve({ id: message.message.id, at: Date.now() });
    });
  });
  const token = await fan();
  const { status, body } = await post(text, token);
  const repliedAt = Date.now();
  const received = await arrived;
  ws.close();

  expect(status).toBe(201);
  expect(body.message).toMatchObject({ matchId: 'demo', name: 'Contract fan', text });
  expect(received.id).toBe(body.message.id);
  // The server sends the message to fans before it replies, so it is never more than a second behind the reply.
  expect(received.at - repliedAt).toBeLessThan(1000);
  const { body: list } = await call<ChatListReply>('GET', '/api/matches/demo/chat');
  expect(list.messages.map((m) => m.id)).toContain(body.message.id);
});

it('gives the sixth message within 10 seconds a 429', async () => {
  const token = await fan();
  for (let i = 0; i < 5; i++) expect((await post(`Contract message ${i}`, token)).status).toBe(201);
  const sixth = await post('Contract message 6', token);
  expect(sixth.status).toBe(429);
  expect(sixth.body.error.code).toBe('TOO_MANY_MESSAGES');
});

it('blocks abuse with a 422', async () => {
  const { status, body } = await post('you are a fucking disgrace', await fan());
  expect(status).toBe(422);
  expect(body.error.code).toBe('MESSAGE_BLOCKED');
});

it('lets cricket talk through', async () => {
  const token = await fan();
  expect((await post('Gandhi Nagar is loud for the death overs', token)).status).toBe(201);
});

it('is for signed-in fans only, and checks the text', async () => {
  expect((await post('hello')).status).toBe(401);
  expect((await post('   ', await fan())).status).toBe(400);
});

it('plays at least three matches at once, each with its own chat', async () => {
  const { body } = await call<MatchesReply>('GET', '/api/matches');
  const ids = body.matches.map((m) => m.id);
  expect(ids).toContain('demo');
  expect(ids.length).toBeGreaterThanOrEqual(3);
  const other = ids.find((id) => id !== 'demo')!;
  const text = `Only here ${randomUUID().slice(0, 8)}`;
  expect((await call('POST', `/api/matches/${other}/chat`, { text }, await fan())).status).toBe(201);
  const texts = async (id: string) => (await call<ChatListReply>('GET', `/api/matches/${id}/chat`)).body.messages.map((m) => m.text);
  expect(await texts(other)).toContain(text);
  expect(await texts('demo')).not.toContain(text);
});

it('takes a cheer from a signed-in fan', async () => {
  expect((await call('POST', '/api/matches/demo/cheers', { cheer: '🔥' }, await fan())).status).toBe(202);
  expect((await call('POST', '/api/matches/demo/cheers', { cheer: '🔥' })).status).toBe(401);
});
