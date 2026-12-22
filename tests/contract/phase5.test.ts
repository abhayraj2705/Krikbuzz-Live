// Phase 5 exit test: predictions and the leaderboard on a running deployment. Set TARGET_URL.
import { randomUUID } from 'node:crypto';
import {
  type AuthReply,
  type BallsReply,
  type Bucket,
  BUCKETS,
  type LeaderboardReply,
  type MatchesReply,
  type MyPredictionsReply,
  type OverKey,
  pointsFor,
} from '@krikbuzz/contracts';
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

const fan = async () => {
  const { body } = await call<AuthReply>('POST', '/api/auth/signup', {
    email: `contract-${randomUUID()}@example.com`,
    password: 'password123',
    name: 'Contract fan',
  });
  return body;
};

const demo = async () => (await call<MatchesReply>('GET', '/api/matches')).body.matches.find((m) => m.id === 'demo')!;
const predict = (token: string, body: object) => call('POST', '/api/matches/demo/predictions', body, token);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The newest ball, to find the over in progress. */
async function latestBall() {
  const { lastSeq } = await demo();
  const { body } = await call<BallsReply>('GET', `/api/matches/demo/balls?since=${lastSeq - 1}`);
  return body.balls.at(-1)!;
}

it('accepts a prediction for the next over, then refuses a second one with 409', async () => {
  const { token } = await fan();
  const { nextOver } = await demo();
  const first = await predict(token, { ...nextOver, bucket: '6-10' });
  expect(first.status).toBe(201);
  const second = await predict(token, { ...nextOver, bucket: '0-5' });
  expect(second.status).toBe(409);
  expect(second.body.error.code).toBe('ALREADY_PREDICTED');
});

it('refuses a late prediction, for the over in progress, with 409 OVER_LOCKED', async () => {
  const { token } = await fan();
  const ball = await latestBall();
  const late = await predict(token, { loop: ball.loop, innings: ball.innings, over: ball.over, bucket: '0-5' });
  expect(late.status).toBe(409);
  expect(late.body.error.code).toBe('OVER_LOCKED');
});

it('rejects a bad bucket with 400, no login with 401 and an unknown match with 404', async () => {
  const { token } = await fan();
  const { nextOver } = await demo();
  expect((await predict(token, { ...nextOver, bucket: '7-9' })).status).toBe(400);
  expect((await call('POST', '/api/matches/demo/predictions', { ...nextOver, bucket: '0-5' })).status).toBe(401);
  expect((await call('POST', '/api/matches/nope/predictions', { ...nextOver, bucket: '0-5' }, token)).status).toBe(404);
});

it(
  'scores 10, 3 and 0 when the over ends, and puts the fans on the leaderboard',
  async () => {
    const fans = await Promise.all(BUCKETS.map(async (bucket) => ({ bucket, ...(await fan()) })));
    const { nextOver } = await demo(); // after the slow signups, so the over is still open
    for (const f of fans) expect((await predict(f.token, { ...nextOver, bucket: f.bucket })).status).toBe(201);

    // Wait for the over to be bowled and scored: about 6 to 12 balls.
    const scored = async (token: string, key: OverKey) => {
      const { body } = await call<MyPredictionsReply>('GET', '/api/matches/demo/predictions/me', undefined, token);
      return body.predictions.find((p) => p.loop === key.loop && p.innings === key.innings && p.over === key.over);
    };
    let mine;
    for (let i = 0; i < 40; i++) {
      mine = await scored(fans[0]!.token, nextOver);
      if (mine?.status !== 'accepted') break;
      await sleep(1000);
    }
    if (mine?.status === 'void') {
      // The innings ended before this over: nobody scores, which is also correct.
      for (const f of fans) expect((await scored(f.token, nextOver))?.status).toBe('void');
      return;
    }
    expect(mine?.status).toBe('scored');

    // The over's runs, from its last ball.
    const balls = (await call<BallsReply>('GET', '/api/matches/demo/balls?since=0')).body.balls.filter(
      (b) => b.loop === nextOver.loop && b.innings === nextOver.innings && b.over === nextOver.over,
    );
    const runs = balls.at(-1)!.overRuns;
    const points = new Map<Bucket, number | null>();
    for (const f of fans) points.set(f.bucket, (await scored(f.token, nextOver))?.points ?? null);
    expect(Object.fromEntries(points)).toEqual(Object.fromEntries(BUCKETS.map((b) => [b, pointsFor(b, runs)])));
    expect([...points.values()]).toContain(10);

    const board = await call<LeaderboardReply>('GET', '/api/matches/demo/leaderboard', undefined, fans[0]!.token);
    expect(board.status).toBe(200);
    expect(board.body.me).toMatchObject({ userId: fans[0]!.user.id, points: pointsFor(fans[0]!.bucket, runs) });
  },
  60_000,
);

it('serves the leaderboard without a login', async () => {
  const { status, body } = await call<LeaderboardReply>('GET', '/api/matches/demo/leaderboard');
  expect(status).toBe(200);
  expect(body).toMatchObject({ loop: expect.any(Number), leaderboard: expect.any(Array), me: null });
});
