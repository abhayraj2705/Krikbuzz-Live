import { useEffect, useEffectEvent, useReducer } from 'react';
import { FeedConnection } from '../../shared/realtime/feed-connection.ts';
import { emptyFeed, feedReducer } from './feed-state.ts';

function socketUrl(matchId: string, since: number | null): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const query = new URLSearchParams({ matchId });
  if (since !== null) query.set('since', String(since));
  return `${scheme}://${location.host}/ws?${query}`;
}

/**
 * The live ball feed for one match. Starts once `since` is known (undefined means "not yet"):
 * the last seq already shown, or null for new balls only. Later changes to `since` are ignored,
 * because the connection tracks its own position from then on.
 */
export function useLiveFeed(matchId: string, since: number | null | undefined) {
  const [state, dispatch] = useReducer(feedReducer, emptyFeed);
  const ready = since !== undefined;
  const startingSeq = useEffectEvent(() => since ?? null);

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
        onStatus: (status) => dispatch({ type: 'status', status }),
      },
    });
    connection.start(startingSeq());
    return () => connection.stop();
  }, [matchId, ready]);

  return state;
}
