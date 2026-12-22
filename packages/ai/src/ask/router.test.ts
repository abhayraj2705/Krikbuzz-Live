import { DEMO_TEAMS } from '@krikbuzz/cricket';
import { describe, expect, it } from 'vitest';
import { ASK_SET } from './ask-set.ts';
import { playersIn, routeByKeywords } from './router.ts';

const roster = DEMO_TEAMS.flatMap((t) => t.players.map((p) => p.name));

describe('routeByKeywords, on the labelled Ask set', () => {
  it.each(ASK_SET)('%s', (question, expected) => {
    expect(routeByKeywords(question, roster)).toEqual(expected);
  });

  it('covers every intent', () => {
    const covered = new Set(ASK_SET.flatMap(([, intents]) => intents.map((i) => i.intent)));
    expect(covered.size).toBe(14);
  });
});

describe('playersIn', () => {
  it('finds full names and surnames, in the order asked, as whole words only', () => {
    expect(playersIn('kulkarni or v. menon?', roster)).toEqual(['R. Kulkarni', 'V. Menon']);
    expect(playersIn('raoul', roster)).toEqual([]);
  });
});
