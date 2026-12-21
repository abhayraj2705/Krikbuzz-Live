import { describe, expect, it } from 'vitest';
import { newMatch } from './engine.ts';
import { matchSummary, nextOver, scorecard } from './summary.ts';
import { allOut, bowl, play, start } from './test-helpers.ts';
import { DEMO_TEAMS } from './teams.ts';

describe('nextOver', () => {
  it('skips the over in progress or about to start', () => {
    expect(nextOver(start())).toEqual({ loop: 1, innings: 1, over: 2 });
    expect(nextOver(play(start(), 3))).toEqual({ loop: 1, innings: 1, over: 2 });
    expect(nextOver(play(start(), 6))).toEqual({ loop: 1, innings: 1, over: 3 });
  });

  it('opens innings 2 over 1 during the last over of innings 1', () => {
    expect(nextOver(play(start(), 114))).toEqual({ loop: 1, innings: 2, over: 1 });
  });

  it('opens the next loop during the last over of innings 2, and after the match', () => {
    const second = play(start(), 120);
    expect(nextOver(play(second, 114))).toEqual({ loop: 2, innings: 1, over: 1 });
    expect(nextOver(allOut(allOut(start())))).toEqual({ loop: 2, innings: 1, over: 1 });
  });
});

describe('matchSummary', () => {
  it('gives the live score', () => {
    const state = bowl(play(start(), 5, { batRuns: 1 }), { batRuns: 4 }).state;
    expect(matchSummary(state)).toMatchObject({
      loop: 1,
      innings: 1,
      battingTeamId: 'mum',
      score: { runs: 9, wickets: 0, legalBalls: 6, overs: '1.0', runRate: 9, target: null },
      nextOver: { loop: 1, innings: 1, over: 3 },
      result: null,
    });
  });

  it('swaps who bats first on even loops', () => {
    expect(matchSummary(newMatch(DEMO_TEAMS, 2)).battingTeamId).toBe('che');
  });
});

describe('scorecard', () => {
  it('lists both cards with names, dismissals and rates', () => {
    let state = bowl(start(), { batRuns: 4 }).state;
    state = bowl(state, { wicket: { kind: 'caught', playerOutId: 'p1' } }).state;
    const card = scorecard(state);
    const inn = card.innings[0]!;
    expect(inn.batting[0]).toEqual({
      id: 'p1', name: 'A. Rao', runs: 4, balls: 2, fours: 1, sixes: 0, strikeRate: 200,
      dismissal: { kind: 'caught', bowlerName: 'K. Iqbal' },
    });
    expect(inn.batting[2]).toMatchObject({ id: 'p3', dismissal: null, balls: 0, strikeRate: 0 });
    expect(inn.yetToBat).toHaveLength(8);
    expect(inn.bowling[0]).toEqual({
      id: 'q6', name: 'K. Iqbal', overs: '0.2', maidens: 0, runs: 4, wickets: 1, economy: 12, wides: 0, noballs: 0,
    });
    expect(inn.extras.total).toBe(0);
    expect(card.current).toEqual({ innings: 1, strikerId: 'p3', nonStrikerId: 'p2', bowlerId: 'q6' });
  });
});
