import type { BallMessage } from '@krikbuzz/contracts';

/** A dot ball in the first over of the first innings. Override what a test needs. */
export function makeBall(facts: Partial<BallMessage> = {}): BallMessage {
  return {
    type: 'ball',
    matchId: 'demo',
    seq: 1,
    loop: 1,
    innings: 1,
    over: 1,
    overText: '0.1',
    legal: true,
    strikerId: 'p1',
    strikerName: 'V. Menon',
    nonStrikerId: 'p2',
    bowlerId: 'q9',
    bowlerName: 'E. Narayan',
    runs: 0,
    batRuns: 0,
    extras: 0,
    extraType: null,
    shot: 'defend',
    zone: 'straight',
    length: 'good',
    wicket: null,
    overRuns: 0,
    overComplete: false,
    inningsComplete: false,
    matchComplete: false,
    score: { runs: 0, wickets: 0, legalBalls: 1, overs: '0.1', runRate: 0, target: null },
    commentary: 'E. Narayan to V. Menon, no run.',
    commentarySource: 'template',
    createdAt: '2026-12-22T10:00:00.000Z',
    ...facts,
  };
}
