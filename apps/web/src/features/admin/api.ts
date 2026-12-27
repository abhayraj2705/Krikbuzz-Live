import type { AdminChatReply, AdminOverview, RetractReply, SimulateReply } from '@krikbuzz/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authHeader, getJson, sendJson } from '../../shared/api/http.ts';
import { useAuth } from '../auth/auth-context.ts';
import { useSignOutOn401 } from '../auth/useSignOutOn401.ts';

export const ADMIN_KEY = 'admin';

/** Refreshed every 5 s, so the last ball's age shows at a glance whether the match is still running. */
export function useAdminOverview(matchId: string) {
  const { token, user } = useAuth();
  const query = useQuery({
    queryKey: [ADMIN_KEY, 'overview', matchId, user?.id],
    queryFn: () => getJson<AdminOverview>(`/api/admin/overview?match=${matchId}`, { headers: authHeader(token) }),
    enabled: user?.role === 'admin',
    refetchInterval: 5000,
  });
  useSignOutOn401(query.error);
  return query;
}

export function useAdminChat(matchId: string) {
  const { token, user } = useAuth();
  const query = useQuery({
    queryKey: [ADMIN_KEY, 'chat', matchId, user?.id],
    queryFn: () => getJson<AdminChatReply>(`/api/admin/matches/${matchId}/chat`, { headers: authHeader(token) }),
    enabled: user?.role === 'admin',
    refetchInterval: 10_000,
  });
  useSignOutOn401(query.error);
  return query;
}

export function useRetract() {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (id: string) => sendJson<RetractReply>('POST', `/api/admin/chat/${id}/retract`, {}, token),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: [ADMIN_KEY] }),
  });
  useSignOutOn401(mutation.error);
  return mutation;
}

export function useSimulate(matchId: string) {
  const { token } = useAuth();
  const mutation = useMutation({
    mutationFn: () => sendJson<SimulateReply>('POST', `/api/matches/${matchId}/simulate`, {}, token),
  });
  useSignOutOn401(mutation.error);
  return mutation;
}
