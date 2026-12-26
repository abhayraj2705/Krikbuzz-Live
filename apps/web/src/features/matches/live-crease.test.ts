import { describe, expect, it } from 'vitest';
import { makeBall } from '../feed/test-balls.ts';
import { liveCrease } from './live-crease.ts';
import { makeScorecard } from './test-scorecard.ts';

const card = makeScorecard();
const ball = (seq: number, facts: Parameters<typeof makeBall>[0] = {}) =>
  makeBall({ seq, loop: 3, innings: 2, strikerId: 'q3', strikerName: 'L. Venkat', nonStrikerId: 'q4', bowlerId: 'p1', bowlerName: 'A. Rao', ...facts });

describe('liveCrease', () => {
  it('is the card itself with no newer balls', () => {
    const crease = liveCrease(card, [ball(120)])!;
    expect(crease.batters.map((b) => [b.name, b.runs, b.onStrike])).toEqual([
      ['L. Venkat', 41, true],
      ['P. Ramaswamy', 12, false],
    ]);
    expect(crease.bowler).toMatchObject({ name: 'A. Rao', overs: '2.4', runs: 22, wickets: 1 });
  });

  it('brings in the new batter after a wicket, and credits the bowler', () => {
    const out = ball(121, { wicket: { kind: 'bowled', playerOutId: 'q3', bowlerCredited: true, newBatterId: 'q5', strikerAfterId: 'q5' } });
    const crease = liveCrease(card, [out])!;
    expect(crease.batters.map((b) => [b.name, b.runs, b.balls, b.onStrike])).toEqual([
      ['J. Krishnan', 0, 0, true],
      ['P. Ramaswamy', 12, 10, false],
    ]);
    expect(crease.bowler).toMatchObject({ overs: '2.5', wickets: 2 });
  });

  it('counts a wide against the bowler but not as a ball faced, and swaps ends at the over', () => {
    const wide = ball(121, { legal: false, extraType: 'wide', extras: 1, runs: 1 });
    const last = ball(122, { batRuns: 2, runs: 2, overComplete: true });
    const crease = liveCrease(card, [wide, last])!;
    expect(crease.batters.find((b) => b.name === 'L. Venkat')).toMatchObject({ runs: 43, balls: 31, onStrike: false });
    expect(crease.batters.find((b) => b.name === 'P. Ramaswamy')?.onStrike).toBe(true);
    expect(crease.bowler).toMatchObject({ overs: '2.5', runs: 25 });
  });

  it('gives up when the balls have moved to another innings, until the card is fetched again', () => {
    expect(liveCrease(card, [makeBall({ seq: 121, loop: 4, innings: 1 })])).toBeNull();
  });
});
