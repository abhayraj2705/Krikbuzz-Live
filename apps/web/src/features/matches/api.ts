import type { MatchesReply, ScorecardReply } from '@krikbuzz/contracts';
import { useQuery } from '@tanstack/react-query';
import { getJson } from '../../shared/api/http.ts';

export const fetchMatches = () => getJson<MatchesReply>('/api/matches');

/** Every live match. All users of the list share one copy, refreshed as often as the keenest of them asks. */
export function useMatches(refetchInterval: number) {
  return useQuery({ queryKey: ['matches'], queryFn: fetchMatches, refetchInterval });
}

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

export const SCORECARD_KEY = 'scorecard';

/**
 * The full card: both innings, the batters at the crease and the bowler. Live balls keep it current in
 * between (see liveCrease), and it is fetched again after a wicket, an over or an innings, so this too only
 * polls as a safety net.
 */
export function useScorecard(matchId: string) {
  return useQuery({
    queryKey: [SCORECARD_KEY, matchId],
    queryFn: () => getJson<ScorecardReply>(`/api/matches/${matchId}/scorecard`),
    refetchInterval: 30_000,
  });
}
