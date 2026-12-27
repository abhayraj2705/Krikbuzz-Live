import { describe, expect, it } from 'vitest';
import { makeBall } from '../feed/test-balls.ts';
import { notesFrom, quickLines } from './notes.ts';

const score = { runs: 40, wickets: 2, legalBalls: 30, overs: '5.0', runRate: 8, target: null };
const wicket = { kind: 'bowled' as const, playerOutId: 'p1', bowlerCredited: true, newBatterId: 'p3', strikerAfterId: 'p3' };

describe('notesFrom', () => {
  it('notes wickets, sixes and the end of an innings, and nothing else', () => {
    const notes = notesFrom(
      [
        makeBall({ seq: 1 }),
        makeBall({ seq: 2, batRuns: 4, runs: 4 }),
        makeBall({ seq: 3, batRuns: 6, runs: 6, score }),
        makeBall({ seq: 4, wicket, score }),
        makeBall({ seq: 5, inningsComplete: true, score }),
      ],
      () => undefined,
    );
    expect(notes.map((n) => n.text)).toEqual(['Six! V. Menon off E. Narayan. 40/2', 'Wicket! V. Menon is out. 40/2', 'Innings over at 40/2']);
  });

  it('notes both the six and the end when a six wins the match', () => {
    const notes = notesFrom([makeBall({ seq: 9, batRuns: 6, runs: 6, inningsComplete: true, matchComplete: true, score })], () => undefined);
    expect(notes.map((n) => n.kind)).toEqual(['six', 'innings']);
    expect(notes[1]!.text).toBe('Match over at 40/2');
  });
});

describe('quickLines', () => {
  it('fits the lines to the last thing that happened', () => {
    const note = (kind: 'wicket' | 'six') => ({ id: 'x', kind, text: '', at: '' });
    expect(quickLines(note('wicket'), 'MUM')).toContain('Huge wicket!');
    expect(quickLines(note('six'), 'MUM')).toContain('What a hit!');
    expect(quickLines(undefined, 'MUM')[0]).toBe('Come on MUM!');
  });
});
