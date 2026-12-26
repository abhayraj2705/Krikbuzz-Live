import { describe, expect, it } from 'vitest';
import { makeBall } from '../feed/test-balls.ts';
import { momentOf, winnerOf } from './moments.ts';

const teams = [
  { id: 'mum', name: 'Mumbai Monsoons', shortName: 'MUM' },
  { id: 'che', name: 'Chennai Comets', shortName: 'CHE' },
];
const context = { battingTeamId: 'che', teams, nameOf: (id: string) => (id === 'p2' ? 'R. Kulkarni' : undefined) };
const chase = (runs: number) => ({ runs, wickets: 5, legalBalls: 120, overs: '20.0', runRate: 8, target: 168 });

describe('momentOf', () => {
  it('celebrates a six and a four, naming batter and bowler', () => {
    expect(momentOf(makeBall({ seq: 7, batRuns: 6, runs: 6 }), context)).toEqual({ kind: 'six', seq: 7, batter: 'V. Menon', bowler: 'E. Narayan' });
    expect(momentOf(makeBall({ seq: 8, batRuns: 4, runs: 4 }), context)).toMatchObject({ kind: 'four', seq: 8 });
  });

  it('counts a six off a no-ball as a six', () => {
    expect(momentOf(makeBall({ legal: false, extraType: 'noball', extras: 1, batRuns: 6, runs: 7 }), context)?.kind).toBe('six');
  });

  it('shows a wicket with how, and the non-striker by name when run out', () => {
    const bowled = makeBall({ wicket: { kind: 'bowled', playerOutId: 'p1', bowlerCredited: true, newBatterId: 'p3', strikerAfterId: 'p3' } });
    expect(momentOf(bowled, context)).toMatchObject({ kind: 'wicket', batter: 'V. Menon', how: 'Bowled' });
    const runOut = makeBall({ wicket: { kind: 'runout', playerOutId: 'p2', bowlerCredited: false, newBatterId: 'p3', strikerAfterId: 'p1' } });
    expect(momentOf(runOut, context)).toMatchObject({ kind: 'wicket', batter: 'R. Kulkarni', how: 'Run out' });
  });

  it('ignores dots, singles, wides and byes', () => {
    expect(momentOf(makeBall(), context)).toBeNull();
    expect(momentOf(makeBall({ batRuns: 1, runs: 1 }), context)).toBeNull();
    expect(momentOf(makeBall({ legal: false, extraType: 'wide', extras: 5, runs: 5 }), context)).toBeNull();
    expect(momentOf(makeBall({ extraType: 'bye', extras: 4, runs: 4 }), context)).toBeNull();
  });

  it('makes the last ball a win, even when it is a six', () => {
    const ball = makeBall({ seq: 9, batRuns: 6, runs: 6, innings: 2, matchComplete: true, score: chase(170) });
    expect(momentOf(ball, context)).toEqual({ kind: 'win', seq: 9, winnerTeamId: 'che', headline: 'Chennai Comets win!' });
  });
});

describe('winnerOf', () => {
  it('gives the chase to the batting side once they pass the target', () => {
    expect(winnerOf(makeBall({ score: chase(168) }), 'che', teams)).toEqual({ winnerTeamId: 'che', headline: 'Chennai Comets win!' });
  });
  it('gives it to the side that batted first when the chase falls short', () => {
    expect(winnerOf(makeBall({ score: chase(150) }), 'che', teams)).toEqual({ winnerTeamId: 'mum', headline: 'Mumbai Monsoons win!' });
  });
  it('calls a tie when the scores are level', () => {
    expect(winnerOf(makeBall({ score: chase(167) }), 'che', teams)).toEqual({ winnerTeamId: null, headline: 'Match tied!' });
  });
});
