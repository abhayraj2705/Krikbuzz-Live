import type { AskReply } from '@krikbuzz/contracts';
import { useMutation } from '@tanstack/react-query';
import { sendJson } from '../../shared/api/http.ts';
import { useAuth } from '../auth/auth-context.ts';
import { useSignOutOn401 } from '../auth/useSignOutOn401.ts';

export function useAsk(matchId: string) {
  const { token } = useAuth();
  const mutation = useMutation({
    mutationFn: (question: string) => sendJson<AskReply>('POST', `/api/matches/${matchId}/ask`, { question }, token),
  });
  useSignOutOn401(mutation.error);
  return mutation;
}
