import type { BallMessage } from '@krikbuzz/contracts';
import { describe, expect, it } from 'vitest';
import { announcement, ballLabel, currentOver, emptyFeed, feedReducer, MAX_BALLS } from './feed-state.ts';
import { makeBall } from './test-balls.ts';

const play = (balls: BallMessage[]) =>
  balls.reduce((state, ball) => feedReducer(state, { type: 'ball', ball, at: 1000 }), emptyFeed);

describe('feedReducer', () => {
  it('appends balls and remembers when the last one arrived', () => {
    const state = play([makeBall({ seq: 1 }), makeBall({ seq: 2 })]);
    expect(state.balls.map((b) => b.seq)).toEqual([1, 2]);
    expect(state.lastBallAt).toBe(1000);
  });

  it('marks a ball that comes on its own as fresh, but not the balls of a catch-up burst', () => {
    let state = feedReducer(emptyFeed, { type: 'ball', ball: makeBall({ seq: 1 }), at: 1000 });
    expect(state.freshSeq).toBeNull(); // the first ball may be the end of a replay
    state = feedReducer(state, { type: 'ball', ball: makeBall({ seq: 2 }), at: 1005 });
    expect(state.freshSeq).toBeNull();
    state = feedReducer(state, { type: 'ball', ball: makeBall({ seq: 3 }), at: 3505 });
    expect(state.freshSeq).toBe(3);
    state = feedReducer(state, { type: 'ball', ball: makeBall({ seq: 4 }), at: 3510 });
    expect(state.freshSeq).toBeNull();
  });

  it('keeps only the current match: a ball from a new loop starts the list again', () => {
    const state = play([makeBall({ seq: 1, loop: 3 }), makeBall({ seq: 2, loop: 4 })]);
    expect(state.balls.map((b) => b.seq)).toEqual([2]);
  });

  it('drops a replayed ball from an older match', () => {
    const state = play([makeBall({ seq: 9, loop: 4 }), makeBall({ seq: 10, loop: 3 })]);
    expect(state.balls.map((b) => b.seq)).toEqual([9]);
  });

  it(`keeps at most ${MAX_BALLS} balls`, () => {
    const balls = Array.from({ length: MAX_BALLS + 5 }, (_, i) => makeBall({ seq: i + 1 }));
    const state = play(balls);
    expect(state.balls).toHaveLength(MAX_BALLS);
    expect(state.balls[0]!.seq).toBe(6);
  });

  it('clears the list on an "ahead" reset, because the server started again from an earlier seq', () => {
    const state = feedReducer(play([makeBall({ seq: 900 })]), { type: 'reset', reset: { type: 'reset', reason: 'ahead', head: 40 } });
    expect(state.balls).toEqual([]);
  });

  it('keeps the list on an "expired" reset, because the replay only adds newer balls', () => {
    const state = feedReducer(play([makeBall({ seq: 10 })]), { type: 'reset', reset: { type: 'reset', reason: 'expired', oldestSeq: 500 } });
    expect(state.balls).toHaveLength(1);
  });

  it('swaps in a live line for a held ball, and ignores one for a ball it does not hold', () => {
    const before = play([makeBall({ seq: 1, commentary: 'Bank.' }), makeBall({ seq: 2, commentary: 'Bank too.' })]);
    const after = feedReducer(before, { type: 'commentary', ballSeq: 2, text: 'Live!' });
    expect(after.balls.map((b) => [b.commentary, b.commentarySource])).toEqual([
      ['Bank.', 'template'],
      ['Live!', 'live'],
    ]);
    expect(after.balls[0]).toBe(before.balls[0]);
    expect(feedReducer(before, { type: 'commentary', ballSeq: 7, text: 'x' })).toBe(before);
  });

  it('records the connection status', () => {
    expect(feedReducer(emptyFeed, { type: 'status', status: 'offline' }).status).toBe('offline');
  });
});

describe('currentOver', () => {
  it('is the balls of the newest over', () => {
    const balls = [
      makeBall({ seq: 1, over: 3, overText: '2.6' }),
      makeBall({ seq: 2, over: 4, overText: '3.1' }),
      makeBall({ seq: 3, over: 4, overText: '3.1', legal: false, extraType: 'wide', extras: 1, runs: 1, batRuns: 0 }),
    ];
    expect(currentOver(balls).map((b) => b.seq)).toEqual([2, 3]);
  });

  it('does not mix innings that share an over number', () => {
    const balls = [makeBall({ seq: 1, innings: 1, over: 20 }), makeBall({ seq: 2, innings: 2, over: 1 })];
    expect(currentOver(balls).map((b) => b.seq)).toEqual([2]);
  });

  it('is empty with no balls', () => {
    expect(currentOver([])).toEqual([]);
  });
});

describe('ballLabel', () => {
  it.each([
    ['a dot ball', {}, '0'],
    ['a four', { batRuns: 4, runs: 4 }, '4'],
    ['a six', { batRuns: 6, runs: 6 }, '6'],
    ['a wicket', { wicket: { kind: 'bowled', playerOutId: 'p1', bowlerCredited: true, newBatterId: 'p3', strikerAfterId: 'p3' } }, 'W'],
    ['a plain wide', { legal: false, extraType: 'wide', extras: 1, runs: 1 }, 'Wd'],
    ['a wide that ran for four more', { legal: false, extraType: 'wide', extras: 5, runs: 5 }, '5Wd'],
    ['a no-ball hit for six', { legal: false, extraType: 'noball', extras: 1, batRuns: 6, runs: 7 }, '7Nb'],
    ['two byes', { extraType: 'bye', extras: 2, runs: 2 }, '2B'],
    ['a leg bye', { extraType: 'legbye', extras: 1, runs: 1 }, '1Lb'],
  ] as const)('labels %s', (_, facts, label) => {
    expect(ballLabel(makeBall(facts))).toBe(label);
  });
});

describe('announcement', () => {
  it('announces a wicket with the score', () => {
    const ball = makeBall({
      commentary: 'Bowled him!',
      wicket: { kind: 'bowled', playerOutId: 'p1', bowlerCredited: true, newBatterId: 'p3', strikerAfterId: 'p3' },
      score: { runs: 40, wickets: 2, legalBalls: 30, overs: '5.0', runRate: 8, target: null },
    });
    expect(announcement(ball, false)).toBe('Wicket. Bowled him! Score 40 for 2.');
  });

  it('announces the end of an over', () => {
    const ball = makeBall({
      over: 5,
      overRuns: 9,
      overComplete: true,
      score: { runs: 40, wickets: 1, legalBalls: 30, overs: '5.0', runRate: 8, target: null },
    });
    expect(announcement(ball, false)).toBe('End of over 5: 9 runs. Score 40 for 1.');
  });

  it('says nothing about an ordinary ball unless every ball is announced', () => {
    const ball = makeBall({ overText: '3.2', commentary: 'Pushed to cover, no run.' });
    expect(announcement(ball, false)).toBeNull();
    expect(announcement(ball, true)).toBe('3.2: Pushed to cover, no run.');
  });

  it('announces the result once the match ends', () => {
    const ball = makeBall({ matchComplete: true, inningsComplete: true, overComplete: true, commentary: 'Four to win it!' });
    expect(announcement(ball, false)).toBe('Four to win it! The match is over.');
  });
});
