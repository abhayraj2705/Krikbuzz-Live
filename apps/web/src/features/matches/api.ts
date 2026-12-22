import type { MatchesReply } from '@krikbuzz/contracts';
import { useQuery } from '@tanstack/react-query';
import { getJson } from '../../shared/api/http.ts';

export const fetchMatches = () => getJson<MatchesReply>('/api/matches');

/**
 * One match from GET /api/matches. The live feed keeps the score current between fetches,
 * and asks for a fresh copy when an innings or match ends, so this only polls as a safety net.
 */
export function useMatch(matchId: string) {
  return useQuery({
    queryKey: ['matches'],
    queryFn: fetchMatches,
    refetchInterval: 30_000,
    select: (reply) => reply.matches.find((m) => m.id === matchId) ?? null,
  });
}
