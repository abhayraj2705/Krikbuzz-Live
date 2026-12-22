import { randomUUID } from 'node:crypto';
import {
  currentInnings,
  DEMO_TEAMS,
  type Delivery,
  fold,
  type MatchState,
  newMatch,
  pickBowler,
  seededRng,
  simulate,
  teamById,
} from '@krikbuzz/cricket';
import type { Commentator } from '@krikbuzz/ai';
import type { CommentaryMessage } from '@krikbuzz/contracts';
import { type Ball, collections, connect, type Store } from '@krikbuzz/store';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLiveCommentary } from '../../apps/worker/src/commentary/live-commentary.ts';
import { MatchWorker } from '../../apps/worker/src/match/match-worker.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';
let store: Store;

beforeAll(async () => {
  store = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
});
afterAll(async () => {
  await store?.db.dropDatabase();
  await store?.close();
});

/** Each test gets its own match id, so tests cannot disturb each other. */
const newId = () => `m-${randomUUID().slice(0, 8)}`;

const silent = () => {};
function makeWorker(matchId: string, simulateFn?: (s: MatchState) => Delivery) {
  const rng = seededRng(11);
  return new MatchWorker({
    client: store.client,
    db: store.db,
    matchId,
    teams: DEMO_TEAMS,
    simulate: simulateFn ?? ((s) => simulate(s, rng)),
    now: Date.now,
    log: silent,
  });
}

/** Innings 1 loses a wicket every ball; innings 2 needs one run. Eleven balls a match. */
function quickMatch(state: MatchState): Delivery {
  const inn = currentInnings(state);
  const bowlerId =
    inn.bowlerId ??
    pickBowler(
      { team: teamById(state, inn.bowlingTeamId), oversBowled: {}, lastOverBowlerId: inn.lastOverBowlerId, oversLeft: 20 },
      seededRng(inn.legalBalls),
    );
  const base = { bowlerId, extraType: null, extras: 0, shot: 'drive', zone: 'cover', length: 'full' };
  return inn.number === 1
    ? { ...base, batRuns: 0, wicket: { kind: 'bowled', playerOutId: inn.strikerId } }
    : { ...base, batRuns: 1, wicket: null };
}

async function ticks(worker: MatchWorker, n: number) {
  const balls = [];
  for (let i = 0; i < n; i++) {
    const ball = await worker.tick();
    if (ball) balls.push(ball);
  }
  return balls;
}

const storedBalls = (matchId: string) =>
  collections(store.db).balls.find({ matchId }, { sort: { seq: 1 } }).toArray();
const matchDoc = async (matchId: string) => (await collections(store.db).matches.findOne({ _id: matchId }))!;
const overs = (matchId: string, filter = {}) =>
  collections(store.db).overs.find({ matchId, ...filter }, { sort: { loop: 1, innings: 1, over: 1 } }).toArray();

/** The stored state must equal the current loop's stored balls replayed. */
async function expectStateMatchesBalls(matchId: string) {
  const m = await matchDoc(matchId);
  const start = m.loopStarts.at(-1)!.seq;
  const balls = (await storedBalls(matchId)).filter((b) => b.seq >= start);
  expect(fold(newMatch(m.teams, m.loop), balls)).toEqual(m.state);
}

describe('starting', () => {
  it('creates the match and its overs, locks over 1 and bowls ball 1', async () => {
    const id = newId();
    const ball = await makeWorker(id).tick();

    expect(ball).toMatchObject({ type: 'ball', matchId: id, seq: 1, loop: 1, innings: 1, over: 1, overText: '0.1' });
    expect(ball?.commentary).toEqual(expect.any(String));
    expect(await matchDoc(id)).toMatchObject({ loop: 1, lastSeq: 1, loopStarts: [{ loop: 1, seq: 1 }] });

    const all = await overs(id);
    expect(all).toHaveLength(41); // 2 innings x 20, plus loop 2 over 1
    expect(all.filter((o) => o.loop === 2)).toMatchObject([{ innings: 1, over: 1, status: 'open' }]);
    expect(all.find((o) => o.loop === 1 && o.innings === 1 && o.over === 1)).toMatchObject({
      status: 'locked',
      lockedAt: expect.any(Date) as Date,
    });
  });
});

describe('a full loop', () => {
  it('plays to the end, then rolls over without resetting seq', async () => {
    const id = newId();
    const worker = makeWorker(id);
    let last;
    for (let i = 0; i < 400 && !last?.matchComplete; i++) last = await worker.tick();
    if (!last?.matchComplete) throw new Error('The match did not finish in 400 balls');
    await expectStateMatchesBalls(id);

    const next = await worker.tick();
    expect(next).toMatchObject({ seq: last.seq + 1, loop: 2, overText: '0.1' });
    expect((await matchDoc(id)).loopStarts).toEqual([
      { loop: 1, seq: 1 },
      { loop: 2, seq: last.seq + 1 },
    ]);
    const seqs = (await storedBalls(id)).map((b) => b.seq);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  }, 30_000);

  it('completes overs with their runs and voids the ones never bowled', async () => {
    const id = newId();
    const balls = await ticks(makeWorker(id, quickMatch), 11);
    expect(balls.at(-1)?.matchComplete).toBe(true);

    const loop1 = await overs(id, { loop: 1 });
    const status = (innings: number, over: number) => loop1.find((o) => o.innings === innings && o.over === over);
    expect(status(1, 1)).toMatchObject({ status: 'completed', runs: 0 });
    expect(status(1, 2)).toMatchObject({ status: 'completed', runs: 0 }); // cut short at the tenth wicket
    expect(status(2, 1)).toMatchObject({ status: 'completed', runs: 1, endedAt: expect.any(Date) as Date });
    expect(loop1.filter((o) => o.status === 'void')).toHaveLength(18 + 19);
    expect(loop1.filter((o) => o.status === 'open')).toHaveLength(0);
  });

  it('keeps only the last three loops in the replay window', async () => {
    const id = newId();
    await ticks(makeWorker(id, quickMatch), 11 * 4 + 1);
    expect((await matchDoc(id)).loopStarts.map((l) => l.loop)).toEqual([3, 4, 5]);
  });
});

describe('failures', () => {
  it('lets a second worker write nothing until it has caught up', async () => {
    const id = newId();
    const a = makeWorker(id);
    const b = makeWorker(id);
    await a.tick();
    await b.recover();
    await a.tick();

    expect(await b.tick()).toBeNull(); // its state is one ball behind
    expect(await b.tick()).toMatchObject({ seq: 3 }); // it recovered from the database
    expect((await storedBalls(id)).map((x) => x.seq)).toEqual([1, 2, 3]);
    await expectStateMatchesBalls(id);
  });

  it('resumes after a crash between locking an over and bowling', async () => {
    const id = newId();
    let crash = true;
    const rng = seededRng(5);
    const crashing = makeWorker(id, (s) => {
      if (crash) {
        crash = false;
        throw new Error('crash');
      }
      return simulate(s, rng);
    });
    expect(await crashing.tick()).toBeNull();
    expect((await overs(id, { loop: 1, innings: 1, over: 1 }))[0]?.status).toBe('locked');

    expect(await makeWorker(id).tick()).toMatchObject({ seq: 1, over: 1 });
  });

  it('loses nothing when restarted at any point', async () => {
    const id = newId();
    for (let restart = 0; restart < 8; restart++) await ticks(makeWorker(id), 7);
    const seqs = (await storedBalls(id)).map((b) => b.seq);
    expect(seqs).toEqual(Array.from({ length: 56 }, (_, i) => i + 1));
    await expectStateMatchesBalls(id);
  });

  it('repairs a stored state that disagrees with the balls', async () => {
    const id = newId();
    await ticks(makeWorker(id), 10);
    const m = await matchDoc(id);
    const damaged = structuredClone(m.state!);
    currentInnings(damaged).runs += 50;
    await collections(store.db).matches.updateOne({ _id: id }, { $set: { state: damaged } });

    const worker = makeWorker(id);
    await worker.recover();
    await expectStateMatchesBalls(id);
    expect(await worker.tick()).toMatchObject({ seq: 11 });
  });

  it('refuses to bowl an over that is not open', async () => {
    const id = newId();
    const worker = makeWorker(id);
    for (let ball = await worker.tick(); !ball?.overComplete; ball = await worker.tick()); // finish over 1
    const lastSeq = (await matchDoc(id)).lastSeq;
    await collections(store.db).overs.updateOne({ matchId: id, loop: 1, innings: 1, over: 2 }, { $set: { status: 'void' } });
    expect(await worker.tick()).toBeNull();
    expect((await matchDoc(id)).lastSeq).toBe(lastSeq);
  });
});

describe('commentary', () => {
  const ballsOf = (matchId: string) =>
    collections(store.db).balls.find({ matchId }, { sort: { seq: 1 } }).toArray();

  /** A commentator under the test's control: each call waits until the test answers it. */
  function heldCommentator() {
    const calls: { ballSeq: number; answer: (line: string | null) => void }[] = [];
    const commentator: Commentator = {
      line: (ball) =>
        new Promise((resolve) => calls.push({ ballSeq: (ball as Ball).seq, answer: resolve })),
      stats: () => ({ calls: 0, accepted: 0, rejected: 0, failed: 0, skipped: 0 }),
    };
    return { commentator, calls };
  }

  function liveWorker(matchId: string, commentator: Commentator) {
    const published: CommentaryMessage[] = [];
    const pending: Promise<void>[] = [];
    const live = createLiveCommentary({ db: store.db, commentator, publish: (m) => published.push(m), log: silent });
    const rng = seededRng(5);
    const worker = new MatchWorker({
      client: store.client,
      db: store.db,
      matchId,
      teams: DEMO_TEAMS,
      simulate: (s) => simulate(s, rng),
      now: Date.now,
      log: silent,
      afterBall: (ball, teams) => void pending.push(live.start(ball, teams)),
    });
    return { worker, published, settle: () => Promise.all(pending) };
  }

  it('stores every ball with a bank line, with no AI at all', async () => {
    const matchId = newId();
    const worker = makeWorker(matchId);
    for (let i = 0; i < 30; i++) await worker.tick();
    const balls = await ballsOf(matchId);
    expect(balls).toHaveLength(30);
    for (const ball of balls) {
      expect(ball.commentarySource).toBe('bank');
      expect(ball.commentary).not.toMatch(/[{}\d]/);
    }
  });

  it('does not wait for the live line: ticks go on while calls are pending', async () => {
    const matchId = newId();
    const { commentator, calls } = heldCommentator();
    const { worker, settle } = liveWorker(matchId, commentator);
    for (let i = 0; i < 5; i++) expect(await worker.tick()).not.toBeNull();
    expect(calls.map((c) => c.ballSeq)).toEqual([1, 2, 3, 4, 5]);
    for (const call of calls) call.answer(null);
    await settle();
  });

  it('swaps in a live line that arrives, and announces it', async () => {
    const matchId = newId();
    const { commentator, calls } = heldCommentator();
    const { worker, published, settle } = liveWorker(matchId, commentator);
    await worker.tick();
    await worker.tick();
    calls[1]!.answer('A lovely line.');
    calls[0]!.answer(null); // late, failed or rejected: the bank line stays
    await settle();
    const [first, second] = await ballsOf(matchId);
    expect(first).toMatchObject({ commentarySource: 'bank' });
    expect(second).toMatchObject({ commentary: 'A lovely line.', commentarySource: 'live' });
    expect(published).toEqual([{ type: 'commentary', matchId, ballSeq: 2, text: 'A lovely line.', source: 'live' }]);
  });

  it('a line for an older loop never lands on a new ball with the same seq', async () => {
    const matchId = newId();
    const { commentator, calls } = heldCommentator();
    const { worker, published, settle } = liveWorker(matchId, commentator);
    await worker.tick();
    // The ball's loop changes under the pending call, as if the match had been reset.
    await collections(store.db).balls.updateOne({ matchId, seq: 1 }, { $set: { loop: 99 } });
    calls[0]!.answer('Too late.');
    await settle();
    expect((await ballsOf(matchId))[0]).toMatchObject({ commentarySource: 'bank' });
    expect(published).toEqual([]);
  });

  it('a commentator that throws does not stop the match', async () => {
    const matchId = newId();
    const commentator: Commentator = {
      line: () => Promise.reject(new Error('boom')),
      stats: () => ({ calls: 0, accepted: 0, rejected: 0, failed: 0, skipped: 0 }),
    };
    const { worker, settle } = liveWorker(matchId, commentator);
    for (let i = 0; i < 3; i++) expect(await worker.tick()).not.toBeNull();
    await settle();
    expect(await ballsOf(matchId)).toHaveLength(3);
  });
});
