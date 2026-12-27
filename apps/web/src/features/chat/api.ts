import type { ChatListReply, ChatMessage, ChatPostReply, Cheer, CheerReply } from '@krikbuzz/contracts';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getJson, sendJson } from '../../shared/api/http.ts';
import { useAuth } from '../auth/auth-context.ts';
import { useSignOutOn401 } from '../auth/useSignOutOn401.ts';

export const CHAT_KEY = 'chat';
/** Messages kept on screen. The server sends the newest 50; live ones are added to those. */
export const KEEP_MESSAGES = 100;

const chatKey = (matchId: string) => [CHAT_KEY, matchId];

/**
 * The match's chat. Live messages come over the WebSocket and are added to this; it is fetched again after a
 * reconnect, for what was missed. It does not poll.
 */
export function useChat(matchId: string) {
  return useQuery({
    queryKey: chatKey(matchId),
    queryFn: () => getJson<ChatListReply>(`/api/matches/${matchId}/chat`),
    staleTime: Infinity,
  });
}

/** Adds a message, once: the poster gets it both in the POST reply and on the WebSocket. */
export function addChatMessage(client: QueryClient, matchId: string, message: ChatMessage) {
  client.setQueryData<ChatListReply>(chatKey(matchId), (reply) => {
    if (!reply || reply.messages.some((m) => m.id === message.id)) return reply;
    return { messages: [...reply.messages, message].slice(-KEEP_MESSAGES) };
  });
}

export function removeChatMessage(client: QueryClient, matchId: string, id: string) {
  client.setQueryData<ChatListReply>(chatKey(matchId), (reply) =>
    reply && { messages: reply.messages.filter((m) => m.id !== id) },
  );
}

/** Sends a cheer. It shows when it comes back on the WebSocket, as it does for everyone else. */
export function useCheer(matchId: string) {
  const { token } = useAuth();
  const mutation = useMutation({
    mutationFn: (cheer: Cheer) => sendJson<CheerReply>('POST', `/api/matches/${matchId}/cheers`, { cheer }, token),
  });
  useSignOutOn401(mutation.error);
  return mutation;
}

export function useSendChat(matchId: string) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (text: string) => sendJson<ChatPostReply>('POST', `/api/matches/${matchId}/chat`, { text }, token),
    onSuccess: ({ message }) => addChatMessage(queryClient, matchId, message),
  });
  useSignOutOn401(mutation.error);
  return mutation;
}
