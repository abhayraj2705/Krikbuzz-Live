/**
 * Phase 11 (G2): the innings summary. The three highlights must match the stored balls, and a failed AI call
 * must leave the template lines.
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createSummaryWriter, type LlmClient, LlmError, templateLines } from '@krikbuzz/ai';
import { DEMO_TEAMS, seededRng, simulate } from '@krikbuzz/cricket';
import type { InningsSummary, SummariesReply, SummaryEvent } from '@krikbuzz/contracts';
import { collections, connect, type Store, summaryId } from '@krikbuzz/store';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/server/src/app.ts';
import { MatchWorker } from '../../apps/worker/src/match/match-worker.ts';
import { createInningsSummaries } from '../../apps/worker/src/summary/innings-summary.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';
const roster = DEMO_TEAMS.flatMap((t) => t.players.map((p) => p.name));

let store: Store;
let server: Server;
let base: string;

beforeAll(async () => {
  store = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  server = createApp({ db: store.db, jwtSecret: 'x'.repeat(32), now: Date.now }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server?.close();
  await store?.db.dropDatabase();
  await store?.close();
});

const llmThat = (complete: LlmClient['complete']): LlmClient => ({ provider: 'deepseek', model: 'test', complete });

/** A worker for a new match, with summaries wired in as main.ts does. */
function setUp(llm: LlmClient | null) {
  const matchId = `summary-${randomUUID().slice(0, 8)}`;
  const events: SummaryEvent[] = [];
  const pending: Promise<unknown>[] = [];
  const summaries = createInningsSummaries({
    db: store.db,
    writer: createSummaryWriter({ llm, roster }),
    publish: (_matchId, json) => events.push(JSON.parse(json) as SummaryEvent),
    now: Date.now,
    log: () => {},
  });
  const rng = seededRng(77);
  const worker = new MatchWorker({
    client: store.client,
    db: store.db,
    matchId,
    teams: DEMO_TEAMS,
    simulate: (s) => simulate(s, rng),
    now: Date.now,
    log: () => {},
    afterBall: (ball) => {
      if (ball.inningsComplete) pending.push(summaries.make(ball.matchId, ball.loop, ball.innings === 2 ? 2 : 1));
    },
  });
  return { matchId, events, pending, summaries, worker };
}

/** Bowls until the first innings ends, and waits for its summary. */
async function firstInnings({ worker, pending }: ReturnType<typeof setUp>) {
  for (let i = 0; i < 200 && pending.length === 0; i++) await worker.tick();
  expect(pending).toHaveLength(1);
  await Promise.all(pending);
}

/** The highlights' figures, counted again straight from the stored balls. */
async function countFromStoredBalls(matchId: string) {
  const balls = await collections(store.db).balls.find({ matchId, loop: 1, innings: 1 }).toArray();
  const batters = new Map<string, { runs: number; balls: number }>();
  const bowlers = new Map<string, { wickets: number; runs: number }>();
  const overs = new Map<number, number>();
  for (const b of balls) {
    const bat = batters.get(b.strikerId) ?? { runs: 0, balls: 0 };
    bat.runs += b.batRuns;
    if (b.extraType !== 'wide') bat.balls++;
    batters.set(b.strikerId, bat);
    const bowl = bowlers.get(b.bowlerId) ?? { wickets: 0, runs: 0 };
    if (b.wicket?.bowlerCredited) bowl.wickets++;
    if (b.extraType !== 'bye' && b.extraType !== 'legbye') bowl.runs += b.runs;
    bowlers.set(b.bowlerId, bowl);
    overs.set(b.over, (overs.get(b.over) ?? 0) + b.runs);
  }
  return { batters, bowlers, overs, last: balls.at(-1)! };
}

async function getSummaries(matchId: string) {
  const res = await fetch(`${base}/api/matches/${matchId}/summaries`);
  return { status: res.status, body: (await res.json()) as SummariesReply };
}

describe('innings summary (phase 11)', () => {
  it('has three highlights that match the stored balls, and the template when the AI call fails', async () => {
    const setup = setUp(llmThat(() => Promise.reject(new LlmError('timeout', 'too slow'))));
    await firstInnings(setup);
    const { matchId, events } = setup;

    const doc = (await collections(store.db).summaries.findOne({ _id: summaryId(matchId, 1, 1) }))!;
    expect(doc.source).toBe('template');
    expect(doc.lines).toEqual(templateLines(doc));
    expect(doc.highlights).toHaveLength(3);

    const counted = await countFromStoredBalls(matchId);
    const [batter, bowler, over] = doc.highlights;
    if (batter.kind !== 'batter' || bowler.kind !== 'bowler' || over.kind !== 'over') throw new Error('wrong order');
    expect(counted.batters.get(batter.playerId)).toEqual({ runs: batter.runs, balls: batter.balls });
    expect(batter.runs).toBe(Math.max(...[...counted.batters.values()].map((b) => b.runs)));
    expect(counted.bowlers.get(bowler.playerId)).toEqual({ wickets: bowler.wickets, runs: bowler.runs });
    expect(bowler.wickets).toBe(Math.max(...[...counted.bowlers.values()].map((b) => b.wickets)));
    expect(counted.overs.get(over.over)).toBe(over.runs);
    expect(over.runs).toBe(Math.max(...counted.overs.values()));
    expect(doc.score).toEqual(counted.last.score); // the innings' final score, as its last ball stored it

    // Sent once, to every hub, and served by the API.
    expect(events.map((e) => e.summary.source)).toEqual(['template']);
    const { status, body } = await getSummaries(matchId);
    expect(status).toBe(200);
    expect(body.summaries).toEqual([events[0]!.summary]);
  });

  it('stores and sends the AI wording when it keeps every figure, after the template', async () => {
    let captured = '';
    const setup = setUp(
      llmThat((request) => {
        captured = request.user;
        // Rewords the template lines given, keeping every figure: as a well-behaved model would.
        const facts = (JSON.parse(request.user) as { facts: string[] }).facts;
        return Promise.resolve(JSON.stringify({ lines: facts.map((line) => `What a show! ${line}`) }));
      }),
    );
    await firstInnings(setup);
    expect(captured).toContain('top-scored');
    expect(setup.events.map((e) => e.summary.source)).toEqual(['template', 'ai']);
    const [first, second] = setup.events.map((e) => e.summary) as [InningsSummary, InningsSummary];
    expect(second.lines).toEqual(first.lines.map((line) => `What a show! ${line}`));
    expect(second.highlights).toEqual(first.highlights);
    expect((await getSummaries(setup.matchId)).body.summaries[0]!.source).toBe('ai');
  });

  it('writes each summary once, however often it is asked, and backfills one a crash missed', async () => {
    const setup = setUp(null);
    await firstInnings(setup);
    const { matchId, summaries, events } = setup;
    await summaries.make(matchId, 1, 1);
    await summaries.backfill(matchId);
    expect(events).toHaveLength(1);

    await collections(store.db).summaries.deleteOne({ _id: summaryId(matchId, 1, 1) }); // as if the worker died first
    await summaries.backfill(matchId);
    expect(events).toHaveLength(2);
    expect(await collections(store.db).summaries.countDocuments({ matchId })).toBe(1);
  });

  it('is 404 for an unknown match, and empty before any innings ends', async () => {
    expect((await getSummaries('no-such-match')).status).toBe(404);
    const setup = setUp(null);
    await setup.worker.tick();
    expect((await getSummaries(setup.matchId)).body).toEqual({ summaries: [] });
  });
});
