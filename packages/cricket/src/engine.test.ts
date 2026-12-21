import { describe, expect, it } from 'vitest';
import { applyBall, currentInnings, runRate } from './engine.ts';
import { allOut, bowl, delivery, play, start } from './test-helpers.ts';

const innings = currentInnings;
const batter = (state: ReturnType<typeof start>, id: string) => innings(state).batters.find((b) => b.id === id)!;
const bowlerCard = (state: ReturnType<typeof start>, id: string) => innings(state).bowlers.find((b) => b.id === id)!;

describe('the scoring table', () => {
  it('normal ball: bat runs to everyone, legal', () => {
    const before = start();
    const { state, ball } = bowl(before, { batRuns: 2 });
    expect(innings(state)).toMatchObject({ runs: 2, legalBalls: 1 });
    expect(batter(state, ball.strikerId)).toMatchObject({ runs: 2, balls: 1 });
    expect(bowlerCard(state, ball.bowlerId)).toMatchObject({ runs: 2, legalBalls: 1 });
    expect(ball).toMatchObject({ runs: 2, batRuns: 2, extras: 0, legal: true });
  });

  it('wide with a run taken: all to the team and bowler, nothing to the batter, not legal', () => {
    const { state, ball } = bowl(start(), { extraType: 'wide', extras: 2 });
    expect(innings(state)).toMatchObject({ runs: 2, legalBalls: 0, extras: { wide: 2, noball: 0, bye: 0, legbye: 0 } });
    expect(batter(state, ball.strikerId)).toMatchObject({ runs: 0, balls: 0 });
    expect(bowlerCard(state, ball.bowlerId)).toMatchObject({ runs: 2, legalBalls: 0, wides: 1 });
    expect(ball.legal).toBe(false);
  });

  it('no-ball: one plus bat runs, batter faces, not legal', () => {
    const { state, ball } = bowl(start(), { extraType: 'noball', extras: 1, batRuns: 4 });
    expect(innings(state)).toMatchObject({ runs: 5, legalBalls: 0, fours: 1 });
    expect(batter(state, ball.strikerId)).toMatchObject({ runs: 4, balls: 1, fours: 1 });
    expect(bowlerCard(state, ball.bowlerId)).toMatchObject({ runs: 5, noballs: 1, legalBalls: 0 });
  });

  it.each(['bye', 'legbye'] as const)('%s: runs to the team only, legal, batter faces', (extraType) => {
    const { state, ball } = bowl(start(), { extraType, extras: 4 });
    expect(innings(state)).toMatchObject({ runs: 4, legalBalls: 1 });
    expect(innings(state).extras[extraType]).toBe(4);
    expect(batter(state, ball.strikerId)).toMatchObject({ runs: 0, balls: 1, fours: 0 });
    expect(bowlerCard(state, ball.bowlerId)).toMatchObject({ runs: 4 - 4, legalBalls: 1 });
  });

  it('run out: completed runs count, the bowler gets no wicket', () => {
    const before = start();
    const { nonStrikerId } = innings(before);
    const { state, ball } = bowl(before, {
      batRuns: 1,
      wicket: { kind: 'runout', playerOutId: nonStrikerId, strikerAfterId: innings(before).strikerId },
    });
    expect(innings(state)).toMatchObject({ runs: 1, wickets: 1, legalBalls: 1 });
    expect(batter(state, ball.strikerId).runs).toBe(1);
    expect(bowlerCard(state, ball.bowlerId).wickets).toBe(0);
    expect(ball.wicket).toMatchObject({ kind: 'runout', bowlerCredited: false });
  });
});

describe('strike', () => {
  it.each([
    ['one run', { batRuns: 1 }, true],
    ['two runs', { batRuns: 2 }, false],
    ['three runs', { batRuns: 3 }, true],
    ['a four', { batRuns: 4 }, false],
    ['a plain wide', { extraType: 'wide' as const, extras: 1 }, false],
    ['a wide with one run', { extraType: 'wide' as const, extras: 2 }, true],
    ['a no-ball with one run', { extraType: 'noball' as const, extras: 1, batRuns: 1 }, true],
    ['one bye', { extraType: 'bye' as const, extras: 1 }, true],
  ])('after %s, swapped: %s', (_label, d, swapped) => {
    const before = start();
    const after = bowl(before, d).state;
    expect(innings(after).strikerId).toBe(swapped ? innings(before).nonStrikerId : innings(before).strikerId);
  });

  it('swaps at the end of an over', () => {
    const before = start();
    expect(innings(play(before, 6)).strikerId).toBe(innings(before).nonStrikerId);
  });

  it('keeps the striker who takes a single off the last ball', () => {
    const before = play(start(), 5);
    expect(innings(bowl(before, { batRuns: 1 }).state).strikerId).toBe(innings(before).strikerId);
  });

  it('puts the new batter on strike after a catch', () => {
    const before = start();
    const { state, ball } = bowl(before, { wicket: { kind: 'caught', playerOutId: innings(before).strikerId } });
    expect(ball.wicket).toMatchObject({ newBatterId: 'p3', strikerAfterId: 'p3', bowlerCredited: true });
    expect(innings(state)).toMatchObject({ strikerId: 'p3', nonStrikerId: innings(before).nonStrikerId });
    expect(innings(state).fallOfWickets).toEqual([{ wicket: 1, runs: 0, playerId: 'p1', overs: '0.1' }]);
  });

  it('lets the simulator choose who faces after a run out', () => {
    const before = start();
    const { strikerId, nonStrikerId } = innings(before);
    const { state } = bowl(before, { wicket: { kind: 'runout', playerOutId: strikerId, strikerAfterId: nonStrikerId } });
    expect(innings(state)).toMatchObject({ strikerId: nonStrikerId, nonStrikerId: 'p3' });
  });
});

describe('labels and score', () => {
  it('labels balls 0.1 to 0.6, then the score reads 1.0', () => {
    let state = start();
    const labels: string[] = [];
    for (let i = 0; i < 6; i++) {
      const result = bowl(state);
      labels.push(result.ball.overText);
      state = result.state;
      if (i === 5) expect(result.ball.score.overs).toBe('1.0');
    }
    expect(labels).toEqual(['0.1', '0.2', '0.3', '0.4', '0.5', '0.6']);
  });

  it('gives a wide the label of the ball that replaces it', () => {
    const state = play(start(), 3);
    expect(bowl(state, { extraType: 'wide', extras: 1 }).ball).toMatchObject({ overText: '0.4', over: 1 });
    expect(bowl(play(start(), 6)).ball).toMatchObject({ overText: '1.1', over: 2 });
  });

  it('computes run rate from legal balls, and 0 before any', () => {
    expect(runRate(0, 0)).toBe(0);
    expect(runRate(112, 88)).toBe(7.64);
    expect(bowl(start(), { extraType: 'wide', extras: 1 }).ball.score).toMatchObject({ runRate: 0, overs: '0.0' });
  });

  it('totals the over with extras included', () => {
    let state = play(start(), 5, { batRuns: 1 });
    state = bowl(state, { extraType: 'wide', extras: 1 }).state;
    const { ball } = bowl(state, { extraType: 'legbye', extras: 2 });
    expect(ball).toMatchObject({ overComplete: true, overRuns: 8 });
  });

  it('records a maiden, which byes do not spoil', () => {
    const state = play(play(start(), 5), 1, { extraType: 'bye', extras: 1 });
    expect(innings(state).bowlers[0]?.maidens).toBe(1);
  });
});

describe('end of innings and match', () => {
  it('ends the innings at the tenth wicket and sets the target', () => {
    let state = bowl(start(), { batRuns: 4 }).state;
    state = play(state, 8, { wicket: undefined });
    const before = state;
    state = allOut(state);
    expect(innings(before).number).toBe(1);
    expect(state.innings[0]).toMatchObject({ wickets: 10, complete: true, runs: 4 });
    expect(innings(state)).toMatchObject({ number: 2, target: 5, battingTeamId: 'che', runs: 0, legalBalls: 0 });
  });

  it('marks the last ball of an innings and names no new batter', () => {
    let state = start();
    let last;
    while (innings(state).number === 1) {
      last = bowl(state, { wicket: { kind: 'bowled', playerOutId: innings(state).strikerId } });
      state = last.state;
    }
    expect(last?.ball).toMatchObject({ inningsComplete: true, overComplete: true, matchComplete: false });
    expect(last?.ball.wicket).toMatchObject({ newBatterId: null, strikerAfterId: null });
  });

  it('ends the innings after 20 overs', () => {
    const state = play(start(), 120);
    expect(state.innings[0]).toMatchObject({ legalBalls: 120, complete: true });
    expect(innings(state).number).toBe(2);
  });

  it('ends the match when a wide reaches the target', () => {
    let state = allOut(bowl(start(), { batRuns: 4 }).state); // target 5
    state = bowl(state, { batRuns: 4 }).state;
    const { state: after, ball } = bowl(state, { extraType: 'wide', extras: 1 });
    expect(ball).toMatchObject({ matchComplete: true, inningsComplete: true, legal: false });
    expect(after.result).toEqual({ winnerTeamId: 'che', text: 'Chennai Comets won by 10 wickets' });
    expect(() => bowl(after)).toThrow(/over/);
  });

  it('gives the win to the side defending', () => {
    const state = allOut(allOut(bowl(start(), { batRuns: 6 }).state));
    expect(state.result).toEqual({ winnerTeamId: 'mum', text: 'Mumbai Monsoons won by 6 runs' });
  });

  it('calls a tie', () => {
    let state = allOut(bowl(start(), { batRuns: 1 }).state);
    state = allOut(bowl(state, { batRuns: 1 }).state);
    expect(state.result).toEqual({ winnerTeamId: null, text: 'Match tied' });
  });

  it('uses the singular for a one-run win', () => {
    let state = allOut(bowl(start(), { batRuns: 2 }).state);
    state = allOut(bowl(state, { batRuns: 1 }).state);
    expect(state.result?.text).toBe('Mumbai Monsoons won by 1 run');
  });
});

describe('refuses impossible deliveries', () => {
  it('a bowler bowling two overs in a row', () => {
    const state = play(start(), 6);
    expect(() => applyBall(state, delivery(state, { bowlerId: innings(state).lastOverBowlerId! }))).toThrow(
      /two overs in a row/,
    );
  });

  it('a change of bowler mid-over', () => {
    const state = play(start(), 1);
    expect(() => applyBall(state, delivery(state, { bowlerId: 'q8' }))).toThrow(/mid-over/);
  });

  it('a fifth over', () => {
    let state = start();
    for (let over = 0; over < 8; over++) state = play(state, 6, { bowlerId: over % 2 ? 'q7' : 'q6' });
    expect(() => applyBall(state, delivery(state, { bowlerId: 'q6' }))).toThrow(/four overs/);
  });

  it.each([
    ['runs off a normal ball beyond 6', { batRuns: 7 }],
    ['extras on a normal ball', { extras: 1 }],
    ['a wide with bat runs', { extraType: 'wide' as const, extras: 1, batRuns: 1 }],
    ['a no-ball without its penalty', { extraType: 'noball' as const, extras: 0 }],
    ['a bye with no runs', { extraType: 'bye' as const, extras: 0 }],
    ['fractional runs', { batRuns: 1.5 }],
    ['a bowler from the batting side', { bowlerId: 'p11' }],
  ])('%s', (_label, d) => {
    expect(() => bowl(start(), d)).toThrow();
  });

  it.each([
    ['caught off a wide', { extraType: 'wide' as const, extras: 1, wicket: { kind: 'caught' as const, playerOutId: 'p1' } }],
    ['the non-striker bowled', { wicket: { kind: 'bowled' as const, playerOutId: 'p2' } }],
    ['a player not batting run out', { wicket: { kind: 'runout' as const, playerOutId: 'p9', strikerAfterId: 'p1' } }],
    ['a run out with no one on strike', { wicket: { kind: 'runout' as const, playerOutId: 'p1', strikerAfterId: 'p9' } }],
  ])('%s', (_label, d) => {
    expect(() => bowl(start(), d)).toThrow();
  });

  it('leaves the input state untouched', () => {
    const before = start();
    const copy = structuredClone(before);
    bowl(before, { batRuns: 4, wicket: { kind: 'caught', playerOutId: 'p1' } });
    expect(before).toEqual(copy);
  });
});
