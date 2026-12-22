// Phase 6 exit test: commentary and Ask on a running deployment. Set TARGET_URL.
// With no AI key on the server, it checks the bank and keyword paths: the app must work fully without AI.
import { randomUUID } from 'node:crypto';
import type { AskReply, AuthReply, BallsReply, MatchesReply } from '@krikbuzz/contracts';
import { expect, it } from 'vitest';

const target = process.env.TARGET_URL?.replace(/\/$/, '');
if (!target) throw new Error('Set TARGET_URL to run the contract tests');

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

const demo = async () => (await call<MatchesReply>('GET', '/api/matches')).body.matches.find((m) => m.id === 'demo')!;

it('gives every new ball a line of commentary, from the bank or live, with no number in it', async () => {
  const { lastSeq } = await demo();
  const { body } = await call<BallsReply>('GET', `/api/matches/demo/balls?since=${Math.max(0, lastSeq - 30)}`);
  const recent = body.balls.filter((b) => b.commentarySource !== 'template');
  expect(recent.length).toBeGreaterThan(0);
  for (const ball of recent) {
    expect(['bank', 'live']).toContain(ball.commentarySource);
    expect(ball.commentary).toMatch(/\w/);
    expect(ball.commentary).not.toMatch(/\d|[{}]/);
  }
});

it('answers the score from the match, as of a ball', async () => {
  const token = await fan();
  const { status, body } = await call<AskReply>('POST', '/api/matches/demo/ask', { question: "What's the score?" }, token);
  const match = await demo();
  expect(status).toBe(200);
  expect(body.refused).toBe(false);
  expect(body.asOfSeq).toBeLessThanOrEqual(match.lastSeq);
  // The answer names the batting side and a runs/wickets score in its overs.
  expect(body.answer).toMatch(/^[A-Z][\w ]+ (are|made) \d+\/\d+ (after|in) \d+\.\d overs/);
  expect(body.answer).toContain(`${body.asOfOver} overs`);
});

it('refuses an off-topic question with a 200', async () => {
  const token = await fan();
  const offTopic = await call<AskReply>('POST', '/api/matches/demo/ask', { question: 'Tell me a joke' }, token);
  expect(offTopic.status).toBe(200);
  expect(offTopic.body).toMatchObject({ refused: true, reason: 'unsupported' });
});

it('is for signed-in fans only, and checks the question', async () => {
  expect((await call('POST', '/api/matches/demo/ask', { question: 'score?' })).status).toBe(401);
  const token = await fan();
  expect((await call('POST', '/api/matches/demo/ask', { question: '' }, token)).status).toBe(400);
});
