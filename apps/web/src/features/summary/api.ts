import type { InningsSummary, SummariesReply } from '@krikbuzz/contracts';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { getJson } from '../../shared/api/http.ts';

export const SUMMARIES_KEY = 'summaries';
const summariesKey = (matchId: string) => [SUMMARIES_KEY, matchId];

/** The match's innings summaries, newest first. New ones come over the WebSocket; it does not poll. */
export function useSummaries(matchId: string) {
  return useQuery({
    queryKey: summariesKey(matchId),
    queryFn: () => getJson<SummariesReply>(`/api/matches/${matchId}/summaries`),
    staleTime: Infinity,
  });
}

const sameInnings = (a: InningsSummary, b: InningsSummary) => a.loop === b.loop && a.innings === b.innings;
const newestFirst = (a: InningsSummary, b: InningsSummary) => b.loop - a.loop || b.innings - a.innings;

/** Adds a summary from the WebSocket, or replaces the one for the same innings, such as its AI wording. */
export function addSummary(client: QueryClient, matchId: string, summary: InningsSummary) {
  client.setQueryData<SummariesReply>(summariesKey(matchId), (reply) => {
    const others = (reply?.summaries ?? []).filter((s) => !sameInnings(s, summary));
    return { summaries: [summary, ...others].sort(newestFirst).slice(0, 4) };
  });
}
