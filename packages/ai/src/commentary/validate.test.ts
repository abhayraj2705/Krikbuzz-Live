import type { BallFacts } from '@krikbuzz/cricket';
import { describe, expect, it } from 'vitest';
import { validateLine } from './validate.ts';

const dot: BallFacts = {
  innings: 1,
  over: 5,
  overText: '4.3',
  legal: true,
  strikerId: 'p4',
  strikerName: 'V. Menon',
  nonStrikerId: 'p2',
  bowlerId: 'q9',
  bowlerName: 'E. Narayan',
  runs: 0,
  batRuns: 0,
  extras: 0,
  extraType: null,
  shot: 'drive',
  zone: 'cover',
  length: 'full',
  wicket: null,
  overRuns: 3,
  overComplete: false,
  inningsComplete: false,
  matchComplete: false,
  score: { runs: 30, wickets: 1, legalBalls: 27, overs: '4.3', runRate: 6.67, target: null },
};
const four: BallFacts = { ...dot, runs: 4, batRuns: 4 };
const six: BallFacts = { ...dot, runs: 6, batRuns: 6, zone: 'long-on' };
const single: BallFacts = { ...dot, runs: 1, batRuns: 1 };
const bowled: BallFacts = {
  ...dot,
  wicket: { kind: 'bowled', playerOutId: 'p4', bowlerCredited: true, newBatterId: 'p5', strikerAfterId: 'p5' },
};
const wide: BallFacts = { ...dot, legal: false, extraType: 'wide', extras: 1, runs: 1, shot: 'leave', zone: 'wide' };
const legBye: BallFacts = { ...dot, legal: true, extraType: 'legbye', extras: 1, runs: 1, zone: 'fine leg' };

const names = { involved: ['V. Menon', 'R. Kulkarni', 'E. Narayan'], roster: ['V. Menon', 'R. Kulkarni', 'E. Narayan', 'A. Rao', 'K. Iqbal'] };
const check = (line: string, ball: BallFacts) => validateLine(line, ball, names);

describe('validateLine', () => {
  it.each([
    ['a dot ball', 'Narayan beats Menon outside off, and the drive finds only air.', dot],
    ['a four, named', 'Menon leans into it and drives for four through cover.', four],
    ['a six, named', 'Menon clears long-on with ease, a huge six!', six],
    ['a single', 'Menon pushes it to cover and they scamper a single.', single],
    ['a wicket', 'Bowled him! Narayan crashes through Menon\'s defence.', bowled],
    ['a wide', 'Narayan strays down the leg side and the umpire signals a wide.', wide],
    ['full names', 'E. Narayan to V. Menon, a solid block back to the bowler.', dot],
    ['a common opening word', 'Lovely line from Narayan, and Menon can only defend.', dot],
    ['third man, a fielding position', 'Menon dabs it down to third man.', dot],
    ['a single leg bye', 'Off the pad, and they take a single.', legBye],
  ])('accepts %s', (_, line, ball) => {
    expect(check(line, ball)).toEqual({ ok: true, line });
  });

  it('trims, and strips quotes a model may wrap the line in', () => {
    expect(check('  "Menon defends solidly."  ', dot)).toEqual({ ok: true, line: 'Menon defends solidly.' });
  });

  it.each([
    ['a digit', 'Menon takes 2 off the over.', dot],
    ['a number word', 'Menon has faced twelve balls now.', dot],
    ['an ordinal', 'The first dot of the over for Narayan.', dot],
    ['"four" on a dot ball', 'Menon drives and it races away for four!', dot],
    ['"four" on a six', 'Menon hits a four and a six in his mind.', six],
    ['"six" on a four', 'That is six all the way!', four],
    ['a boundary on a dot ball', 'Menon finds the boundary with a crisp drive.', dot],
    ['a maximum on a four', 'A maximum from Menon!', four],
    ['a wicket that did not happen', 'Menon is caught at cover!', dot],
    ['a wicket line that ignores the wicket', 'Menon drives handsomely to cover.', bowled],
    ['a single on a dot ball', 'Menon taps it to cover for a quick single.', dot],
    ['a single on a wide', 'Narayan sprays it wide and they scamper a single.', wide],
    ['a wide on a legal ball', 'Narayan bowls a wide down leg.', dot],
    ['a no-ball on a legal ball', 'Overstepped! That is a no-ball from Narayan.', dot],
    ['a player not in the ball', 'Rao watches from the other end as Menon defends.', dot],
    ['an invented name', 'Menon defends, and Sharma at cover is applauding.', dot],
    ['an invented name starting a sentence', 'Sharma drives to cover.', dot],
    ['an invented name starting a later sentence', 'Menon defends. Sharma nods.', dot],
    ['an invented name with a capital inside', 'Menon defends, and McCullum at cover is applauding.', dot],
    ['two sentences joined by a newline', 'Menon defends.\nNarayan glares.', dot],
    ['nothing', '   ', dot],
    ['an essay', `Menon defends ${'very '.repeat(40)}solidly.`, dot],
  ])('rejects %s', (_, line, ball) => {
    expect(check(line, ball).ok).toBe(false);
  });
});
