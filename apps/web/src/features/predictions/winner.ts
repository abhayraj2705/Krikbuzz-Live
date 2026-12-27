import type { LeaderboardEntry, LeaderboardReply } from '@krikbuzz/contracts';
import { useQuery } from '@tanstack/react-query';
import { authHeader, getJson } from '../../shared/api/http.ts';
import { useAuth } from '../auth/auth-context.ts';

/** A finished match's final board. It no longer changes, so it is fetched once. Null: no match to ask about yet. */
export function useFinalBoard(matchId: string, loop: number | null) {
  const { token, user } = useAuth();
  return useQuery({
    queryKey: ['final-board', matchId, loop, user?.id],
    queryFn: () =>
      getJson<LeaderboardReply>(`/api/matches/${matchId}/leaderboard?loop=${loop}`, { headers: authHeader(token) }),
    enabled: loop !== null && loop > 0,
    staleTime: Infinity,
  });
}

/** Everyone sharing first place. Nobody wins with no points. */
export const winnersOf = (board: LeaderboardReply): LeaderboardEntry[] =>
  board.leaderboard.filter((e) => e.rank === 1 && e.points > 0);

/** "Asha", "Asha and Ravi", "Asha, Ravi and 3 others". */
export function namesOf(winners: { name: string }[]): string {
  const [a, b] = winners.map((w) => w.name);
  if (winners.length <= 1) return a ?? '';
  if (winners.length === 2) return `${a} and ${b}`;
  const others = winners.length - 2;
  return `${a}, ${b} and ${others} other${others === 1 ? '' : 's'}`;
}

/** One line for the chat and the leaderboard, or null when no one scored. */
export function winnerLine(board: LeaderboardReply): string | null {
  const winners = winnersOf(board);
  if (winners.length === 0) return null;
  return `${namesOf(winners)} won match ${board.loop}'s leaderboard with ${winners[0]!.points} points`;
}
