import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { currentInnings, DEMO_TEAMS, type Delivery, type MatchState, seededRng, simulate } from '@krikbuzz/cricket';
import type { AuthReply, Bucket, LeaderboardReply, MyPredictionsReply, PredictionReply } from '@krikbuzz/contracts';
import { collections } from '@krikbuzz/store';
import { ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/server/src/app.ts';
import { connect, type Database } from '../../apps/server/src/db/connect.ts';
import { HttpError } from '../../apps/server/src/common/http-error.ts';
import { createPredictionService, type PausePoint } from '../../apps/server/src/modules/predictions/predictions.service.ts';
import { MatchWorker } from '../../apps/worker/src/match/match-worker.ts';
import { createOverScorer } from '../../apps/worker/src/predictions/over-scorer.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';

let database: Database;
let server: Server;
let base: string;
/** The server's clock. Tests move it to expire the leaderboard cache. */
let now = Date.now();

beforeAll(async () => {
  database = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  const app = createApp({ db: database.db, jwtSecret: 'x'.repeat(32), now: () => now });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server?.close();
  await database?.db.dropDatabase();
  await database?.close();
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
  return { status: res.status, body: (await res.json()) as T & { error: { code: string } } };
}

async function newFan(name = 'Asha') {
  const { body } = await call<AuthReply>('POST', '/api/auth/signup', {
    email: `${randomUUID()}@example.com`,
    password: 'password123',
    name,
  });
  return { token: body.token, id: body.user.id, name };
}

/** Bowls the same thing every ball: `runs` off the bat, or a wicket. The simulator picks a legal bowler. */
function scripted(ball: (state: MatchState) => { runs: number; wicket?: boolean }) {
  const rng = seededRng(5);
  return (state: MatchState): Delivery => {
    const { runs, wicket } = ball(state);
    return {
      ...simulate(state, rng),
      extraType: null,
      extras: 0,
      batRuns: runs,
      wicket: wicket ? { kind: 'bowled', playerOutId: currentInnings(state).strikerId } : null,
    };
  };
}

const dots = scripted(() => ({ runs: 0 }));
/** Innings 1: a wicket every ball, all out in 10. Innings 2: one run wins it. Eleven balls a match. */
const quick = scripted((s) => (currentInnings(s).number === 1 ? { runs: 0, wicket: true } : { runs: 1 }));

async function startMatch(simulate: (s: MatchState) => Delivery) {
  const matchId = `m-${randomUUID().slice(0, 8)}`;
  const worker = new MatchWorker({
    client: database.client,
    db: database.db,
    matchId,
    teams: DEMO_TEAMS,
    simulate,
    now: Date.now,
    log: () => {},
  });
  const scorer = createOverScorer({ db: database.db, matchId, now: Date.now });
  const bowl = async (balls: number) => {
    for (let i = 0; i < balls; i++) if (!(await worker.tick())) throw new Error('tick failed');
  };
  await bowl(1); // starts loop 1 and locks over 1
  return { matchId, worker, scorer, bowl };
}

const predict = (matchId: string, token: string, body: object) =>
  call<PredictionReply>('POST', `/api/matches/${matchId}/predictions`, body, token);

const over = (matchId: string, loop: number, innings: number, n: number) =>
  collections(database.db).overs.findOne({ matchId, loop, innings, over: n });

describe('POST /api/matches/:id/predictions', () => {
  it('accepts a prediction for an over that has not started', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    const { status, body } = await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '6-10' });
    expect(status).toBe(201);
    expect(body.prediction).toEqual({
      matchId,
      loop: 1,
      innings: 1,
      over: 2,
      bucket: '6-10',
      status: 'accepted',
      points: null,
    });
  });

  it('needs a login', async () => {
    const { matchId } = await startMatch(dots);
    const { status } = await call('POST', `/api/matches/${matchId}/predictions`, { innings: 1, over: 2, bucket: '0-5' });
    expect(status).toBe(401);
  });

  it.each([
    ['an unknown bucket', { innings: 1, over: 2, bucket: '20+' }],
    ['over 21', { innings: 1, over: 21, bucket: '0-5' }],
    ['a missing innings', { over: 2, bucket: '0-5' }],
  ])('rejects %s with 400', async (_, body) => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    const { status, body: reply } = await predict(matchId, fan.token, body);
    expect(status).toBe(400);
    expect(reply.error.code).toBe('INVALID_INPUT');
  });

  it('gives 404 for an unknown match', async () => {
    const fan = await newFan();
    const { status, body } = await predict('no-such-match', fan.token, { innings: 1, over: 2, bucket: '0-5' });
    expect(status).toBe(404);
    expect(body.error.code).toBe('MATCH_NOT_FOUND');
  });

  it('gives 409 ALREADY_PREDICTED for a second prediction on the same over, and keeps the first', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '0-5' });
    const { status, body } = await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '11+' });
    expect(status).toBe(409);
    expect(body.error.code).toBe('ALREADY_PREDICTED');
    const rows = await collections(database.db).predictions.find({ matchId }).toArray();
    expect(rows.map((r) => r.bucket)).toEqual(['0-5']);
  });

  it('gives 409 OVER_LOCKED once the over has started, every time, and leaves no row behind', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    for (let i = 0; i < 2; i++) {
      const { status, body } = await predict(matchId, fan.token, { innings: 1, over: 1, bucket: '0-5' });
      expect(status).toBe(409);
      expect(body.error.code).toBe('OVER_LOCKED');
    }
    expect(await collections(database.db).predictions.countDocuments({ matchId })).toBe(0);
  });

  it('gives 409 OVER_LOCKED for an over that does not exist yet, such as a match two ahead', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    const { status, body } = await predict(matchId, fan.token, { loop: 3, innings: 1, over: 1, bucket: '0-5' });
    expect(status).toBe(409);
    expect(body.error.code).toBe('OVER_LOCKED');
  });

  it('opens over 1 of the next match only when the loop is given, and never moves a started over there', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    const implicit = await predict(matchId, fan.token, { innings: 1, over: 1, bucket: '0-5' });
    expect(implicit.body.error.code).toBe('OVER_LOCKED');

    const explicit = await predict(matchId, fan.token, { loop: 2, innings: 1, over: 1, bucket: '0-5' });
    expect(explicit.status).toBe(201);
    expect(explicit.body.prediction).toMatchObject({ loop: 2, innings: 1, over: 1 });
  });

  it('accepts exactly one of 20 identical requests sent together', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    const replies = await Promise.all(
      Array.from({ length: 20 }, () => predict(matchId, fan.token, { innings: 1, over: 3, bucket: '6-10' })),
    );
    const statuses = replies.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(19);
    expect(await collections(database.db).predictions.countDocuments({ matchId, status: 'accepted' })).toBe(1);
  });

  it('replaces its own pending row left by a crash more than 5 s ago', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    await collections(database.db).predictions.insertOne({
      _id: new ObjectId(),
      matchId,
      loop: 1,
      innings: 1,
      over: 2,
      userId: new ObjectId(fan.id),
      name: fan.name,
      bucket: '0-5',
      status: 'pending',
      points: null,
      createdAt: new Date(now - 6000),
      expiresAt: new Date(now + 60_000),
    });
    const { status, body } = await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '11+' });
    expect(status).toBe(201);
    expect(body.prediction.bucket).toBe('11+');
  });

  it('does not replace a pending row from a request still in flight', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    await collections(database.db).predictions.insertOne({
      _id: new ObjectId(),
      matchId,
      loop: 1,
      innings: 1,
      over: 2,
      userId: new ObjectId(fan.id),
      name: fan.name,
      bucket: '0-5',
      status: 'pending',
      points: null,
      createdAt: new Date(now - 1000),
      expiresAt: new Date(now + 60_000),
    });
    const { status } = await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '11+' });
    expect(status).toBe(409);
  });

  it('lists my own predictions', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan();
    await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '0-5' });
    await predict(matchId, fan.token, { innings: 1, over: 3, bucket: '11+' });
    const other = await newFan('Ravi');
    await predict(matchId, other.token, { innings: 1, over: 2, bucket: '6-10' });

    const { status, body } = await call<MyPredictionsReply>('GET', `/api/matches/${matchId}/predictions/me`, undefined, fan.token);
    expect(status).toBe(200);
    expect(body.predictions.map((p) => [p.over, p.bucket])).toEqual([
      [3, '11+'],
      [2, '0-5'],
    ]);
  });
});

describe('a request paused on either side of the lock', () => {
  const gate = () => {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { open, opened };
  };
  const user = { _id: new ObjectId(), name: 'Asha' };

  it('paused after its insert, while the over starts: rejected, and its row removed', async () => {
    const { matchId, bowl } = await startMatch(dots);
    const paused = gate();
    const reached = gate();
    const service = createPredictionService(database.db, {
      now: Date.now,
      pause: async (point: PausePoint) => {
        if (point !== 'inserted') return;
        reached.open();
        await paused.opened;
      },
    });
    const request = service.predict(matchId, user, { innings: 1, over: 2, bucket: '0-5' });
    await reached.opened;
    await bowl(6); // the rest of over 1, then the first ball of over 2 locks it
    expect((await over(matchId, 1, 1, 2))?.status).toBe('locked');
    paused.open();

    await expect(request).rejects.toMatchObject({ status: 409, code: 'OVER_LOCKED' } satisfies Partial<HttpError>);
    expect(await collections(database.db).predictions.countDocuments({ matchId })).toBe(0);
  });

  it('paused after its check, while the over is bowled and scored: accepted, and scored on the next sweep', async () => {
    const { matchId, bowl, scorer } = await startMatch(dots);
    const paused = gate();
    const reached = gate();
    const service = createPredictionService(database.db, {
      now: Date.now,
      pause: async (point: PausePoint) => {
        if (point !== 'checked') return;
        reached.open();
        await paused.opened;
      },
    });
    const request = service.predict(matchId, user, { innings: 1, over: 2, bucket: '0-5' });
    await reached.opened;
    await bowl(11); // over 2 is bowled in full
    await scorer.sweep();
    expect((await over(matchId, 1, 1, 2))?.status).toBe('scored');
    paused.open();

    await expect(request).resolves.toMatchObject({ status: 'accepted' });
    await scorer.sweep(); // the over ended under 60 s ago, so it is swept again
    const row = await collections(database.db).predictions.findOne({ matchId });
    expect(row).toMatchObject({ status: 'scored', points: 10 });
  });
});

describe('scoring', () => {
  it('gives 10, 3 and 0 for the exact, neighbouring and other buckets', async () => {
    const { matchId, bowl, scorer } = await startMatch(dots); // every over is 0 runs
    const guesses: Bucket[] = ['0-5', '6-10', '11+'];
    for (const bucket of guesses) {
      const fan = await newFan();
      expect((await predict(matchId, fan.token, { innings: 1, over: 2, bucket })).status).toBe(201);
    }
    await bowl(11);
    expect((await over(matchId, 1, 1, 2))?.status).toBe('completed');
    await scorer.sweep();

    const rows = await collections(database.db).predictions.find({ matchId }).toArray();
    expect(Object.fromEntries(rows.map((r) => [r.bucket, [r.status, r.points]]))).toEqual({
      '0-5': ['scored', 10],
      '6-10': ['scored', 3],
      '11+': ['scored', 0],
    });
    expect((await over(matchId, 1, 1, 2))?.status).toBe('scored');
  });

  it('scoring twice changes nothing', async () => {
    const { matchId, bowl, scorer } = await startMatch(dots);
    const fan = await newFan();
    await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '0-5' });
    await bowl(11);
    await scorer.sweep();
    const strip = (rows: object[]) => rows.map((r) => JSON.stringify(r));
    const once = strip(await collections(database.db).predictions.find({ matchId }).toArray());
    await scorer.sweep();
    await scorer.sweep();
    const thrice = strip(await collections(database.db).predictions.find({ matchId }).toArray());
    expect(thrice).toEqual(once);
  });

  it('scores an over cut short on its actual runs, and voids the overs never bowled', async () => {
    const { matchId, bowl, scorer } = await startMatch(quick); // innings 1 all out in over 2
    const fan = await newFan();
    await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '0-5' });
    await predict(matchId, fan.token, { innings: 1, over: 5, bucket: '0-5' });
    await bowl(9);
    await scorer.sweep();

    const rows = await collections(database.db).predictions.find({ matchId }, { sort: { over: 1 } }).toArray();
    expect(rows.map((r) => [r.over, r.status, r.points])).toEqual([
      [2, 'scored', 10],
      [5, 'void', null],
    ]);
    expect((await over(matchId, 1, 1, 5))?.status).toBe('void');
  });

  it('leaves pending rows alone: only accepted ones are scored', async () => {
    const { matchId, bowl, scorer } = await startMatch(dots);
    await collections(database.db).predictions.insertOne({
      _id: new ObjectId(),
      matchId,
      loop: 1,
      innings: 1,
      over: 2,
      userId: new ObjectId(),
      name: 'Ghost',
      bucket: '0-5',
      status: 'pending',
      points: null,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    await bowl(11);
    await scorer.sweep();
    expect(await collections(database.db).predictions.findOne({ matchId })).toMatchObject({ status: 'pending', points: null });
  });
});

describe('GET /api/matches/:id/leaderboard', () => {
  const board = (matchId: string, query = '', token?: string) =>
    call<LeaderboardReply>('GET', `/api/matches/${matchId}/leaderboard${query}`, undefined, token);

  it('ranks by points, then exact hits, then user id, sharing a rank on a tie, and includes fans on zero', async () => {
    const { matchId } = await startMatch(dots);
    const { predictions } = collections(database.db);
    const ids = Array.from({ length: 4 }, () => new ObjectId()).sort((a, b) => a.toHexString().localeCompare(b.toHexString()));
    const row = (userId: ObjectId, name: string, over: number, points: number) => ({
      _id: new ObjectId(),
      matchId,
      loop: 1,
      innings: 1,
      over,
      userId,
      name,
      bucket: '0-5' as const,
      status: 'scored' as const,
      points,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    await predictions.insertMany([
      // Bea and Dev tie on points and exact hits: the same rank, the lower user id first.
      row(ids[3]!, 'Dev', 2, 10),
      row(ids[3]!, 'Dev', 3, 3),
      row(ids[1]!, 'Bea', 2, 10),
      row(ids[1]!, 'Bea', 3, 3),
      row(ids[2]!, 'Cal', 2, 10),
      row(ids[0]!, 'Abe', 2, 0), // on zero, and still listed
    ]);
    now += 10_000; // past any cached board
    const { status, body } = await board(matchId, '?loop=1');
    expect(status).toBe(200);
    expect(body.loop).toBe(1);
    expect(body.leaderboard).toEqual([
      { rank: 1, userId: ids[1]!.toHexString(), name: 'Bea', points: 13, exact: 1 },
      { rank: 1, userId: ids[3]!.toHexString(), name: 'Dev', points: 13, exact: 1 },
      { rank: 3, userId: ids[2]!.toHexString(), name: 'Cal', points: 10, exact: 1 },
      { rank: 4, userId: ids[0]!.toHexString(), name: 'Abe', points: 0, exact: 0 },
    ]);
    expect(body.me).toBeNull();
  });

  it('puts more exact hits ahead on equal points', async () => {
    const { matchId } = await startMatch(dots);
    const { predictions } = collections(database.db);
    // Both on 30: A from three exact hits, B from ten neighbours. B has the lower id, so only exact hits put A first.
    const [b, a] = [new ObjectId(), new ObjectId()];
    const row = (userId: ObjectId, name: string, over: number, points: number) => ({
      _id: new ObjectId(),
      matchId,
      loop: 1,
      innings: 1 + Math.floor((over - 1) / 20),
      over: ((over - 1) % 20) + 1,
      userId,
      name,
      bucket: '0-5' as const,
      status: 'scored' as const,
      points,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    await predictions.insertMany([
      ...[1, 2, 3].map((o) => row(a, 'A', o, 10)),
      ...Array.from({ length: 10 }, (_, i) => row(b, 'B', i + 1, 3)),
    ]);
    now += 10_000;
    const { body } = await board(matchId, '?loop=1');
    expect(body.leaderboard.map((e) => [e.rank, e.name, e.points, e.exact])).toEqual([
      [1, 'A', 30, 3],
      [2, 'B', 30, 0],
    ]);
  });

  it('lists a fan on zero as soon as they predict, before the over is scored', async () => {
    const { matchId } = await startMatch(dots);
    const fan = await newFan('Zoya');
    await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '0-5' });
    now += 10_000;
    const { body } = await board(matchId, '?loop=1');
    expect(body.leaderboard).toEqual([{ rank: 1, userId: fan.id, name: 'Zoya', points: 0, exact: 0 }]);
  });

  it('shows my own entry when logged in', async () => {
    const { matchId, bowl, scorer } = await startMatch(dots);
    const fan = await newFan('Meera');
    await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '6-10' });
    await bowl(11);
    await scorer.sweep();
    now += 10_000;
    const { body } = await board(matchId, '', fan.token);
    expect(body.me).toEqual({ rank: 1, userId: fan.id, name: 'Meera', points: 3, exact: 0 });
  });

  it('caches the board for 2 s', async () => {
    const { matchId, bowl, scorer } = await startMatch(dots);
    now += 10_000;
    expect((await board(matchId, '?loop=1')).body.leaderboard).toEqual([]);
    const fan = await newFan();
    await predict(matchId, fan.token, { innings: 1, over: 2, bucket: '0-5' });
    await bowl(11);
    await scorer.sweep();
    expect((await board(matchId, '?loop=1')).body.leaderboard).toEqual([]);
    now += 2001;
    expect((await board(matchId, '?loop=1')).body.leaderboard).toHaveLength(1);
  });

  it('keeps showing the finished match, final over included, until the next match scores its first over', async () => {
    const { matchId, bowl, scorer } = await startMatch(quick);
    const fan = await newFan();
    // Innings 2 over 1 is the final over: one ball, one run.
    await predict(matchId, fan.token, { innings: 2, over: 1, bucket: '0-5' });
    await bowl(10); // the rest of innings 1, then the winning run
    await scorer.sweep();
    await bowl(1); // the next match starts
    await scorer.sweep();
    now += 10_000;

    const during = await board(matchId);
    expect(during.body.loop).toBe(1);
    expect(during.body.leaderboard).toEqual([expect.objectContaining({ userId: fan.id, points: 10, exact: 1 })]);

    await bowl(5); // loop 2's first over, six wickets
    await scorer.sweep();
    now += 10_000;
    const after = await board(matchId);
    expect(after.body.loop).toBe(2);
    expect(after.body.leaderboard).toEqual([]);
    expect((await board(matchId, '?loop=1')).body.leaderboard).toHaveLength(1);
  });

  it('gives 404 for an unknown match and 400 for a bad loop', async () => {
    expect((await board('no-such-match')).status).toBe(404);
    const { matchId } = await startMatch(dots);
    expect((await board(matchId, '?loop=abc')).status).toBe(400);
  });
});
