import type { BallMessage, MatchListItem } from '@krikbuzz/contracts';
import { describe, expect, it } from 'vitest';
import { makeBall } from '../feed/test-balls.ts';
import { nextOverFrom } from './next-over.ts';

const match = (facts: Partial<MatchListItem> = {}): MatchListItem => ({
  id: 'demo',
  name: 'MUM vs CHE',
  status: 'live',
  teams: [],
  lastSeq: 100,
  loop: 3,
  innings: 1,
  battingTeamId: 'mum',
  score: { runs: 50, wickets: 2, legalBalls: 38, overs: '6.2', runRate: 7.9, target: null },
  nextOver: { loop: 3, innings: 1, over: 8 },
  complete: false,
  result: null,
  ...facts,
});

const ballAt = (legalBalls: number, facts: Partial<BallMessage> = {}) =>
  makeBall({ seq: 101, loop: 3, innings: 1, score: { runs: 0, wickets: 0, legalBalls, overs: '', runRate: 0, target: null }, ...facts });

describe('nextOverFrom', () => {
  it('uses the match reply when no newer ball has arrived', () => {
    expect(nextOverFrom(match(), null)).toEqual({ key: { loop: 3, innings: 1, over: 8 }, ballsUntilLock: 4 });
    expect(nextOverFrom(match(), ballAt(40, { seq: 100 }))).toEqual({ key: { loop: 3, innings: 1, over: 8 }, ballsUntilLock: 4 });
  });

  it('follows a newer ball: the over after the one in progress, locking when this one ends', () => {
    expect(nextOverFrom(match(), ballAt(39))).toEqual({ key: { loop: 3, innings: 1, over: 8 }, ballsUntilLock: 3 });
    expect(nextOverFrom(match(), ballAt(41))).toEqual({ key: { loop: 3, innings: 1, over: 8 }, ballsUntilLock: 1 });
  });

  it('after an over ends, skips the over about to start', () => {
    expect(nextOverFrom(match(), ballAt(42, { overComplete: true }))).toEqual({
      key: { loop: 3, innings: 1, over: 9 },
      ballsUntilLock: 6,
    });
  });

  it('a wide does not count towards the lock', () => {
    const wide = ballAt(41, { legal: false, extraType: 'wide' });
    expect(nextOverFrom(match(), wide).ballsUntilLock).toBe(1);
  });

  it('during the last over of innings 1, offers innings 2 over 1', () => {
    expect(nextOverFrom(match(), ballAt(116))).toEqual({ key: { loop: 3, innings: 2, over: 1 }, ballsUntilLock: 4 });
  });

  it('once innings 1 ends, offers innings 2 over 2', () => {
    const end = ballAt(80, { inningsComplete: true, overComplete: true });
    expect(nextOverFrom(match(), end)).toEqual({ key: { loop: 3, innings: 2, over: 2 }, ballsUntilLock: 6 });
  });

  it('during the last over of innings 2, offers the next match', () => {
    expect(nextOverFrom(match(), ballAt(117, { innings: 2 }))).toEqual({
      key: { loop: 4, innings: 1, over: 1 },
      ballsUntilLock: 3,
    });
  });

  it('once the match ends, offers the next match, locking on the next ball', () => {
    const end = ballAt(90, { innings: 2, inningsComplete: true, overComplete: true, matchComplete: true });
    expect(nextOverFrom(match(), end)).toEqual({ key: { loop: 4, innings: 1, over: 1 }, ballsUntilLock: 1 });
  });

  it('reads a finished match from the reply the same way', () => {
    expect(nextOverFrom(match({ complete: true, nextOver: { loop: 4, innings: 1, over: 1 } }), null)).toEqual({
      key: { loop: 4, innings: 1, over: 1 },
      ballsUntilLock: 1,
    });
  });
});
