import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DEMO_TEAMS, fold, matchSummary, newMatch, scorecard, seededRng, simulate } from '@krikbuzz/cricket';
import type { ErrorReply } from '@krikbuzz/contracts';
import { type Ball, connect, type Store } from '@krikbuzz/store';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/server/src/app.ts';
import { MatchWorker } from '../../apps/worker/src/match/match-worker.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';

let store: Store;
let server: Server;
let base: string;
let worker: MatchWorker;

interface BallsReply extends ErrorReply {
  balls: Ball[];
  oldestSeq: number;
  truncated?: true;
}
interface MatchesReply {
  matches: (ReturnType<typeof matchSummary> & { id: string; teams: unknown[] })[];
}
type Card = ReturnType<typeof scorecard>;
type ScorecardReply = Omit<Card, 'innings'> & {
  matchId: string;
  lastSeq: number;
  innings: (Card['innings'][number] & { overs: { over: number; runs: number; wickets: number }[] })[];
};

const get = async <T = BallsReply>(path: string): Promise<{ status: number; body: T }> => {
  const res = await fetch(base + path);
  return { status: res.status, body: (await res.json()) as T };
};

beforeAll(async () => {
  store = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  const app = createApp({ db: store.db, jwtSecret: 'x'.repeat(32), now: Date.now });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const rng = seededRng(3);
  worker = new MatchWorker({
    client: store.client,
    db: store.db,
    matchId: 'demo',
    teams: DEMO_TEAMS,
    simulate: (s) => simulate(s, rng),
    now: Date.now,
    log: () => {},
  });
  for (let i = 0; i < 20; i++) await worker.tick();
});

afterAll(async () => {
  server?.close();
  await store?.db.dropDatabase();
  await store?.close();
});

describe('GET /api/matches', () => {
  it('lists the demo with its score, last seq and the over to predict', async () => {
    const { status, body } = await get<MatchesReply>('/api/matches');
    expect(status).toBe(200);
    expect(body.matches).toHaveLength(1);
    expect(body.matches[0]).toMatchObject({
      id: 'demo',
      name: 'Mumbai Monsoons vs Chennai Comets',
      status: 'live',
      loop: 1,
      lastSeq: 20,
      innings: 1,
      score: { runs: expect.any(Number), wickets: expect.any(Number), overs: expect.any(String) },
      nextOver: { loop: 1, innings: 1, over: expect.any(Number) },
    });
    expect(body.matches[0]?.teams).toEqual([
      { id: 'mum', name: 'Mumbai Monsoons', shortName: 'MUM' },
      { id: 'che', name: 'Chennai Comets', shortName: 'CHE' },
    ]);
  });
});

describe('GET /api/matches/:id/balls', () => {
  it('returns every ball after since, in order, in the documented shape', async () => {
    const { status, body } = await get('/api/matches/demo/balls?since=15');
    expect(status).toBe(200);
    expect(body.balls.map((b) => b.seq)).toEqual([16, 17, 18, 19, 20]);
    expect(body.oldestSeq).toBe(1);
    expect(body.truncated).toBeUndefined();
    const ball = body.balls[0]!;
    expect(ball).toMatchObject({ type: 'ball', matchId: 'demo', seq: 16, loop: 1, commentarySource: 'bank' });
    expect(ball.createdAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(ball).not.toHaveProperty('_id');
    expect(ball).not.toHaveProperty('expiresAt');
  });

  it('treats a missing since as 0, and returns nothing past the head', async () => {
    expect((await get('/api/matches/demo/balls')).body.balls).toHaveLength(20);
    expect((await get('/api/matches/demo/balls?since=0')).body.balls).toHaveLength(20);
    expect((await get('/api/matches/demo/balls?since=999')).body.balls).toEqual([]);
  });

  it.each(['-1', 'abc', '1.5', '1e3', '', '99999999999999999999'])('rejects since=%s', async (since) => {
    const { status, body } = await get(`/api/matches/demo/balls?since=${since}`);
    expect(status).toBe(400);
    expect(body.error.code).toBe('INVALID_INPUT');
  });

  it('rejects since given twice', async () => {
    expect((await get('/api/matches/demo/balls?since=1&since=2')).status).toBe(400);
  });

  it('is 404 for an unknown match', async () => {
    expect((await get('/api/matches/nope/balls?since=0')).status).toBe(404);
  });
});

describe('the replay window', () => {
  it('marks a since older than the window as truncated', async () => {
    const m = await store.db.collection('matches').findOneAndUpdate(
      { _id: 'demo' as never },
      { $set: { loopStarts: [{ loop: 1, seq: 10 }] } },
    );
    try {
      const { body } = await get('/api/matches/demo/balls?since=3');
      expect(body).toMatchObject({ oldestSeq: 10, truncated: true });
      expect(body.balls[0]?.seq).toBe(10);
      expect((await get('/api/matches/demo/balls?since=9')).body.truncated).toBeUndefined();
      expect((await get('/api/matches/demo/balls?since=0')).body.truncated).toBeUndefined();
    } finally {
      await store.db.collection('matches').updateOne({ _id: 'demo' as never }, { $set: { loopStarts: m!.loopStarts } });
    }
  });
});

describe('GET /api/matches/:id/scorecard', () => {
  it('equals the scorecard rebuilt from the balls', async () => {
    const { status, body } = await get<ScorecardReply>('/api/matches/demo/scorecard');
    expect(status).toBe(200);
    expect(body).toMatchObject({ matchId: 'demo', lastSeq: 20 });
    const balls = (await get('/api/matches/demo/balls?since=0')).body.balls;
    const { matchId, lastSeq, ...rest } = body;
    // The overs come from the balls, not the engine's card. The next test checks them.
    const innings = rest.innings.map((i) => {
      const plain: Partial<typeof i> = { ...i };
      delete plain.overs;
      return plain;
    });
    const card = { ...rest, innings };
    expect([matchId, lastSeq]).toEqual(['demo', 20]);
    expect(card).toEqual(JSON.parse(JSON.stringify(scorecard(fold(newMatch(DEMO_TEAMS, 1), balls)))));
  });

  it('gives each over its runs and wickets, adding up to the totals', async () => {
    const { innings } = (await get<ScorecardReply>('/api/matches/demo/scorecard')).body;
    expect(innings.length).toBeGreaterThan(0);
    for (const { overs, score } of innings) {
      expect(overs.map((o) => o.over)).toEqual(Array.from({ length: Math.max(1, Math.ceil(score.legalBalls / 6)) }, (_, i) => i + 1));
      expect(overs.reduce((sum, o) => sum + o.runs, 0)).toBe(score.runs);
      expect(overs.reduce((sum, o) => sum + o.wickets, 0)).toBe(score.wickets);
    }
  });

  it('is 404 for an unknown match', async () => {
    expect((await get('/api/matches/nope/scorecard')).status).toBe(404);
  });
});
