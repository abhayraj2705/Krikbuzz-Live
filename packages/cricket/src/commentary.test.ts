import { expect, it } from 'vitest';
import { templateLine } from './commentary.ts';
import { bowl, start } from './test-helpers.ts';

it.each([
  [{ batRuns: 4, shot: 'drive', zone: 'cover' }, 'K. Iqbal to A. Rao, FOUR, drive to cover.'],
  [{ batRuns: 6, shot: 'loft', zone: 'long-on' }, 'K. Iqbal to A. Rao, SIX, loft over long-on.'],
  [{ batRuns: 1, shot: 'push', zone: 'point' }, 'K. Iqbal to A. Rao, one run, push to point.'],
  [{ extraType: 'wide' as const, extras: 1 }, 'K. Iqbal to A. Rao, wide.'],
  [{ extraType: 'noball' as const, extras: 1, batRuns: 2 }, 'K. Iqbal to A. Rao, no-ball, two runs off the bat.'],
  [{ extraType: 'legbye' as const, extras: 1 }, 'K. Iqbal to A. Rao, one run, leg byes.'],
  [{ wicket: { kind: 'lbw' as const, playerOutId: 'p1' } }, 'K. Iqbal to A. Rao, OUT! LBW.'],
  [{ wicket: { kind: 'runout' as const, playerOutId: 'p1', strikerAfterId: 'p2' } }, 'K. Iqbal to A. Rao, OUT! Run out.'],
])('describes %o', (d, line) => {
  expect(templateLine(bowl(start(), d).ball)).toBe(line);
});
