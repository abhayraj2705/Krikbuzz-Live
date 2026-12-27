import { useEffect, useEffectEvent, useReducer } from 'react';
import { socketUrl as wsUrl } from '../../shared/api/backend.ts';
import { FeedConnection, type FeedListener } from '../../shared/realtime/feed-connection.ts';
import { emptyFeed, feedReducer } from './feed-state.ts';

function socketUrl(matchId: string, since: number | null): string {
  const query = new URLSearchParams({ matchId });
  if (since !== null) query.set('since', String(since));
  return wsUrl(`/ws?${query}`);
}

/**
 * The live ball feed for one match, and its chat and summary events. Starts once `since` is known (undefined means "not yet"):
 * the last seq already shown, or null for new balls only. Later changes to `since` are ignored,
 * because the connection tracks its own position from then on.
 */
export function useLiveFeed(
  matchId: string,
  since: number | null | undefined,
  chat: Pick<FeedListener, 'onChat' | 'onChatRetracted' | 'onCheer' | 'onSummary'> = {},
) {
  const [state, dispatch] = useReducer(feedReducer, emptyFeed);
  const ready = since !== undefined;
  const startingSeq = useEffectEvent(() => since ?? null);
  // Effect events, so new handlers on each render neither restart the socket nor go stale.
  const onChat = useEffectEvent<NonNullable<FeedListener['onChat']>>((event) => chat.onChat?.(event));
  const onChatRetracted = useEffectEvent<NonNullable<FeedListener['onChatRetracted']>>((event) => chat.onChatRetracted?.(event));
  const onCheer = useEffectEvent<NonNullable<FeedListener['onCheer']>>((event) => chat.onCheer?.(event));
  const onSummary = useEffectEvent<NonNullable<FeedListener['onSummary']>>((event) => chat.onSummary?.(event));

  useEffect(() => {
    if (!ready) return;
    const connection = new FeedConnection({
      url: (from) => socketUrl(matchId, from),
      createSocket: (url) => new WebSocket(url),
      win: window,
      doc: document,
      isOnline: () => navigator.onLine,
      random: Math.random,
      listener: {
        onBall: (ball) => dispatch({ type: 'ball', ball, at: Date.now() }),
        onReset: (reset) => dispatch({ type: 'reset', reset }),
        onCommentary: ({ ballSeq, text }) => dispatch({ type: 'commentary', ballSeq, text }),
        onChat: (event) => onChat(event),
        onChatRetracted: (event) => onChatRetracted(event),
        onCheer: (event) => onCheer(event),
        onSummary: (event) => onSummary(event),
        onStatus: (status) => dispatch({ type: 'status', status }),
      },
    });
    connection.start(startingSeq());
    return () => connection.stop();
  }, [matchId, ready]);

  return state;
}
