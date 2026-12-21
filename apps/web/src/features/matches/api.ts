import type { MatchesReply } from '@krikbuzz/contracts';
import { useQuery } from '@tanstack/react-query';
import { getJson } from '../../shared/api/http.ts';

export const fetchMatches = () => getJson<MatchesReply>('/api/matches');

/**
 * One match from GET /api/matches, refreshed every ball.
 * Phase 3 replaces the polling with the WebSocket feed.
 */
export function useMatch(matchId: string) {
  return useQuery({
    queryKey: ['matches'],
    queryFn: fetchMatches,
    refetchInterval: 2500,
    select: (reply) => reply.matches.find((m) => m.id === matchId) ?? null,
  });
}
