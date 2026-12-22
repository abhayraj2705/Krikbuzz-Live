import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { panelId, TabList, tabId } from '../../shared/ui/Tabs.tsx';
import { useMediaQuery } from '../../shared/ui/useMediaQuery.ts';
import { AskPanel } from '../ask/AskPanel.tsx';
import { useAuth } from '../auth/auth-context.ts';
import { Announcer } from '../feed/Announcer.tsx';
import { ConnectionBanner } from '../feed/ConnectionBanner.tsx';
import { Feed } from '../feed/Feed.tsx';
import { currentOver } from '../feed/feed-state.ts';
import { useLiveFeed } from '../feed/useLiveFeed.ts';
import { LEADERBOARD_KEY, PREDICTIONS_KEY } from '../predictions/api.ts';
import { Leaderboard } from '../predictions/Leaderboard.tsx';
import { PredictPanel } from '../predictions/PredictPanel.tsx';
import { useMatch } from './api.ts';
import { Scoreboard } from './Scoreboard.tsx';

/** How many recent balls the feed opens with. */
export const OPENING_BALLS = 24;
/** The worker scores an over right after its last ball; this leaves it time before the board is fetched again. */
const REFRESH_AFTER_OVER_MS = 3000;

const TABS = [
  { id: 'feed', label: 'Feed' },
  { id: 'predict', label: 'Predict' },
  { id: 'ask', label: 'Ask' },
  { id: 'leaderboard', label: 'Leaderboard' },
];
const PREFIX = 'match';

/** A tab's panel on a phone. On a wide screen every panel shows at once, so the class ignores the tab. */
function Panel({ id, selected, className, children }: { id: string; selected: string; className: string; children: ReactNode }) {
  return (
    <div
      id={panelId(PREFIX, id)}
      role="tabpanel"
      aria-labelledby={tabId(PREFIX, id)}
      className={`${id === selected ? 'flex' : 'hidden'} min-h-0 flex-col lg:flex ${className}`}
    >
      {children}
    </div>
  );
}

function Account() {
  const { user, signOut } = useAuth();
  if (!user) return null;
  return (
    <div className="flex items-center gap-2 text-sm text-slate-300">
      <span className="max-w-32 truncate">{user.name}</span>
      <button
        type="button"
        onClick={signOut}
        className="min-h-11 px-2 text-sky-300 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        Log out
      </button>
    </div>
  );
}

/**
 * Scoreboard on top. On a phone, tabs for the feed, predictions, Ask and the leaderboard; on a wide screen,
 * the feed with the others beside it. Chat arrives in a later phase.
 */
export function MatchScreen({ matchId, refreshDelayMs = REFRESH_AFTER_OVER_MS }: { matchId: string; refreshDelayMs?: number }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('feed');
  // Tailwind's lg breakpoint, where every panel shows at once and the tabs are hidden.
  const wide = useMediaQuery('(min-width: 64rem)');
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

  // Keyed on the over's last ball, not the newest ball, so the next ball does not cancel the timer.
  const lastOverEnd = feed.balls.findLast((b) => b.overComplete)?.seq;
  useEffect(() => {
    if (lastOverEnd === undefined) return;
    const timer = setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: [LEADERBOARD_KEY, matchId] });
      void queryClient.invalidateQueries({ queryKey: [PREDICTIONS_KEY, matchId] });
    }, refreshDelayMs);
    return () => clearTimeout(timer);
  }, [lastOverEnd, matchId, queryClient, refreshDelayMs]);

  return (
    <div className="mx-auto flex h-dvh max-w-6xl flex-col">
      <header className="flex min-h-14 items-center justify-between gap-4 px-4">
        <h1 className="text-xl font-bold">Krikbuzz Live</h1>
        <Account />
      </header>
      <ConnectionBanner status={feed.status} lastBallAt={feed.lastBallAt} />
      <div className="shrink-0 border-b border-slate-800">
        <Scoreboard matchId={matchId} latest={latest} thisOver={currentOver(feed.balls)} />
      </div>
      <TabList label="Match" tabs={TABS} selected={tab} onSelect={setTab} idPrefix={PREFIX} className="lg:hidden" />

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[1fr_24rem]">
        <Panel id="feed" selected={tab} className="flex-1">
          <div className="flex justify-end px-4">
            <Announcer ball={latest} />
          </div>
          <Feed balls={feed.balls} status={feed.status} active={wide || tab === 'feed'} />
        </Panel>
        <div className="contents lg:flex lg:min-h-0 lg:flex-col lg:gap-6 lg:overflow-y-auto lg:border-l lg:border-slate-800 lg:p-4">
          <Panel id="predict" selected={tab} className="flex-1 overflow-y-auto p-4 lg:flex-none lg:overflow-visible lg:p-0">
            <PredictPanel matchId={matchId} match={match} latest={latest} />
          </Panel>
          <Panel id="ask" selected={tab} className="flex-1 overflow-y-auto p-4 lg:flex-none lg:overflow-visible lg:p-0">
            <AskPanel matchId={matchId} signInHere={!wide && tab === 'ask'} />
          </Panel>
          <Panel id="leaderboard" selected={tab} className="flex-1 overflow-y-auto p-4 lg:flex-none lg:overflow-visible lg:p-0">
            <Leaderboard matchId={matchId} currentLoop={match?.loop} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
