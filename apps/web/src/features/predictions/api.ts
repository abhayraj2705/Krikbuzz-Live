import type {
  Bucket,
  LeaderboardReply,
  MyPredictionsReply,
  OverKey,
  PredictionReply,
} from '@krikbuzz/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ApiError, authHeader, getJson, sendJson } from '../../shared/api/http.ts';
import { useAuth } from '../auth/auth-context.ts';

/** Every prediction and leaderboard query starts with one of these, so one over ending can refresh them all. */
export const PREDICTIONS_KEY = 'predictions';
export const LEADERBOARD_KEY = 'leaderboard';

/** A token the API no longer accepts means the fan must log in again. */
function useSignOutOn401(error: unknown) {
  const { signOut } = useAuth();
  useEffect(() => {
    if (error instanceof ApiError && error.status === 401) signOut();
  }, [error, signOut]);
}

export function useMyPredictions(matchId: string) {
  const { token, user } = useAuth();
  const query = useQuery({
    queryKey: [PREDICTIONS_KEY, matchId, user?.id],
    queryFn: () =>
      getJson<MyPredictionsReply>(`/api/matches/${matchId}/predictions/me`, { headers: authHeader(token) }),
    enabled: !!token,
    refetchInterval: 30_000,
  });
  useSignOutOn401(query.error);
  return query;
}

export function usePredict(matchId: string) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (body: OverKey & { bucket: Bucket }) =>
      sendJson<PredictionReply>('POST', `/api/matches/${matchId}/predictions`, body, token),
    onSettled: () => {
      // Success, a duplicate or a lock: in every case the fan's list and the board may have changed.
      void queryClient.invalidateQueries({ queryKey: [PREDICTIONS_KEY, matchId] });
      void queryClient.invalidateQueries({ queryKey: [LEADERBOARD_KEY, matchId] });
    },
  });
  useSignOutOn401(mutation.error);
  return mutation;
}

export function useLeaderboard(matchId: string) {
  const { token, user } = useAuth();
  return useQuery({
    queryKey: [LEADERBOARD_KEY, matchId, user?.id],
    queryFn: () => getJson<LeaderboardReply>(`/api/matches/${matchId}/leaderboard`, { headers: authHeader(token) }),
    refetchInterval: 30_000,
  });
}
