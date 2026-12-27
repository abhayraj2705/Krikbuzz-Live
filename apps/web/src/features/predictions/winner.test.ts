import type { LeaderboardEntry } from '@krikbuzz/contracts';
import { describe, expect, it } from 'vitest';
import { namesOf, winnerLine } from './winner.ts';

const entry = (rank: number, name: string, points: number): LeaderboardEntry => ({ rank, userId: name, name, points, exact: 0 });
const board = (...leaderboard: LeaderboardEntry[]) => ({ loop: 7, leaderboard, me: null });

describe('winnerLine', () => {
  it('names the winner and the points', () => {
    expect(winnerLine(board(entry(1, 'Asha', 43), entry(2, 'Ravi', 20)))).toBe("Asha won match 7's leaderboard with 43 points");
  });

  it('names everyone sharing first place', () => {
    expect(winnerLine(board(entry(1, 'Asha', 43), entry(1, 'Ravi', 43), entry(3, 'Cal', 3)))).toMatch(/^Asha and Ravi won/);
    expect(namesOf(['A', 'B', 'C'].map((name) => ({ name })))).toBe('A, B and 1 other');
    expect(namesOf(['A', 'B', 'C', 'D'].map((name) => ({ name })))).toBe('A, B and 2 others');
  });

  it('has no winner when no one played, or no one scored', () => {
    expect(winnerLine(board())).toBeNull();
    expect(winnerLine(board(entry(1, 'Asha', 0)))).toBeNull();
  });
});
