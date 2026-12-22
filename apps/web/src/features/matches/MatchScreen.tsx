import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Announcer } from '../feed/Announcer.tsx';
import { ConnectionBanner } from '../feed/ConnectionBanner.tsx';
import { Feed } from '../feed/Feed.tsx';
import { currentOver } from '../feed/feed-state.ts';
import { useLiveFeed } from '../feed/useLiveFeed.ts';
import { useMatch } from './api.ts';
import { Scoreboard } from './Scoreboard.tsx';

/** How many recent balls the feed opens with. */
export const OPENING_BALLS = 24;

/** Scoreboard on top, the ball-by-ball feed below. Later phases add Predict, Leaderboard, Chat and Ask tabs. */
export function MatchScreen({ matchId }: { matchId: string }) {
  const queryClient = useQueryClient();
  const { data: match } = useMatch(matchId);
  // Wait for the match reply, then open the feed a few balls back. No match yet: new balls only.
  const since = match === undefined ? undefined : match === null ? null : Math.max(0, match.lastSeq - OPENING_BALLS);
  const feed = useLiveFeed(matchId, since);
  const latest = feed.balls.at(-1) ?? null;

  // A new innings or match changes the batting side and the result, which only the match reply has.
  const needsFreshMatch =
    !!latest && !!match && (latest.inningsComplete || latest.loop !== match.loop || latest.innings !== match.innings);
  useEffect(() => {
    if (needsFreshMatch) void queryClient.invalidateQueries({ queryKey: ['matches'] });
  }, [needsFreshMatch, latest?.seq, queryClient]);

  return (
    <div className="mx-auto flex h-dvh max-w-3xl flex-col">
      <header className="flex items-center justify-between gap-4 px-4 pt-3">
        <h1 className="text-xl font-bold">Krikbuzz Live</h1>
        <Announcer ball={latest} />
      </header>
      <ConnectionBanner status={feed.status} lastBallAt={feed.lastBallAt} />
      <div className="shrink-0 border-b border-slate-800">
        <Scoreboard matchId={matchId} latest={latest} thisOver={currentOver(feed.balls)} />
      </div>
      <main className="flex min-h-0 flex-1 flex-col">
        <Feed balls={feed.balls} status={feed.status} />
      </main>
    </div>
  );
}
