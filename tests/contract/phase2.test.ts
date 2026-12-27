// Phase 2 exit test: the live feed and scorecard of a running deployment. Set TARGET_URL.
import { fold, newMatch, scorecard, type MatchState } from '@krikbuzz/cricket';
import type { Ball } from '@krikbuzz/store';
import { expect, it } from 'vitest';

const target = process.env.TARGET_URL?.replace(/\/$/, '');
if (!target) throw new Error('Set TARGET_URL to run the contract tests');

const get = async <T>(path: string) => {
  const res = await fetch(target + path);
  return { status: res.status, body: (await res.json()) as T };
};
interface BallsReply {
  balls: Ball[];
  oldestSeq: number;
}
interface MatchesReply {
  matches: { id: string; lastSeq: number; loop: number; nextOver: object; score: object }[];
}
type EngineCard = ReturnType<typeof scorecard>;
type Overs = { over: number; runs: number; wickets: number }[];
type Scorecard = Omit<EngineCard, 'innings'> & {
  matchId: string;
  lastSeq: number;
  innings: (EngineCard['innings'][number] & { overs?: Overs })[];
};

const demo = async () => {
  const { body } = await get<MatchesReply>('/api/matches');
  const match = body.matches.find((m) => m.id === 'demo');
  if (!match) throw new Error('The demo match is missing');
  return match;
};

it('lists the demo with a score and the over to predict', async () => {
  expect(await demo()).toMatchObject({
    lastSeq: expect.any(Number),
    nextOver: { loop: expect.any(Number), innings: expect.any(Number), over: expect.any(Number) },
    score: { runs: expect.any(Number), wickets: expect.any(Number), overs: expect.any(String) },
  });
});

it('bowls at least one ball every 3 seconds', async () => {
  const before = (await demo()).lastSeq;
  await new Promise((resolve) => setTimeout(resolve, 6_500));
  expect((await demo()).lastSeq - before).toBeGreaterThanOrEqual(2);
});

it('returns every ball after since, in order and without gaps', async () => {
  const { status, body } = await get<BallsReply>('/api/matches/demo/balls?since=0');
  expect(status).toBe(200);
  const seqs = body.balls.map((b) => b.seq);
  expect(seqs[0]).toBe(body.oldestSeq);
  expect(seqs).toEqual(seqs.map((_, i) => body.oldestSeq + i));
  for (const ball of body.balls) expect(ball).toMatchObject({ type: 'ball', matchId: 'demo' });

  const from = seqs.at(-5)!;
  const later = await get<BallsReply>(`/api/matches/demo/balls?since=${from}`);
  expect(later.body.balls[0]?.seq).toBe(from + 1);
});

it('rejects a bad since and an unknown match', async () => {
  expect((await get('/api/matches/demo/balls?since=-1')).status).toBe(400);
  expect((await get('/api/matches/demo/balls?since=abc')).status).toBe(400);
  expect((await get('/api/matches/nope/balls?since=0')).status).toBe(404);
});

it('serves a scorecard that equals its own balls replayed', async () => {
  const card = (await get<Scorecard>('/api/matches/demo/scorecard')).body;
  const { balls } = (await get<BallsReply>('/api/matches/demo/balls?since=0')).body;
  const mine = balls.filter((b) => b.loop === card.loop && b.seq <= card.lastSeq);
  const { teams } = card;
  // newMatch puts the side batting first first, whatever the loop, so undo that for even loops.
  const original: MatchState['teams'] = card.loop % 2 === 1 ? teams : [teams[1], teams[0]];
  const rebuilt = scorecard(fold(newMatch(original, card.loop), mine));
  const { matchId, lastSeq, ...rest } = card;
  // The overs are added up from the balls, not part of the engine's card: checked against the same balls here.
  const innings = rest.innings.map((i) => {
    const total = (key: 'runs' | 'wickets') => i.overs?.reduce((sum, o) => sum + o[key], 0);
    expect([total('runs'), total('wickets')]).toEqual([i.score.runs, i.score.wickets]);
    const plain: Partial<typeof i> = { ...i };
    delete plain.overs;
    return plain;
  });
  const served = { ...rest, innings };
  expect([matchId, lastSeq]).toEqual(['demo', expect.any(Number)]);
  expect(served).toEqual(JSON.parse(JSON.stringify(rebuilt)));
});
