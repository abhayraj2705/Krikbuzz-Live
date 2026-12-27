import { useQueryClient } from '@tanstack/react-query';
import { lazy, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { panelId, TabList, tabId } from '../../shared/ui/Tabs.tsx';
import { useMediaQuery } from '../../shared/ui/useMediaQuery.ts';
import { AskPanel } from '../ask/AskPanel.tsx';
import { momentOf } from '../celebrations/moments.ts';
import { AccountMenu } from '../auth/AccountMenu.tsx';
import { addChatMessage, CHAT_KEY, removeChatMessage } from '../chat/api.ts';
import { ChatPanel } from '../chat/ChatPanel.tsx';
import type { FloatingCheer } from '../chat/Cheers.tsx';
import { type MatchNote, notesFrom } from '../chat/notes.ts';
import { Announcer } from '../feed/Announcer.tsx';
import { ConnectionBanner } from '../feed/ConnectionBanner.tsx';
import { Feed } from '../feed/Feed.tsx';
import { currentOver } from '../feed/feed-state.ts';
import { useLiveFeed } from '../feed/useLiveFeed.ts';
import { LEADERBOARD_KEY, PREDICTIONS_KEY, useLeaderboard } from '../predictions/api.ts';
import { Leaderboard } from '../predictions/Leaderboard.tsx';
import { PredictPanel } from '../predictions/PredictPanel.tsx';
import { useFinalBoard, winnerLine } from '../predictions/winner.ts';
import { WinnerCard } from '../predictions/WinnerCard.tsx';
import { Link } from '../../shared/routing/Link.tsx';
import { ScorecardPanel } from '../scorecard/ScorecardPanel.tsx';
import { WicketAlerts } from '../push/WicketAlerts.tsx';
import { addSummary, SUMMARIES_KEY, useSummaries } from '../summary/api.ts';
import { InningsSummaryCard } from '../summary/InningsSummaryCard.tsx';
import { SCORECARD_KEY, useMatch, useMatches, useScorecard } from './api.ts';
import { MatchSwitcher } from './MatchSwitcher.tsx';
import { Scoreboard } from './Scoreboard.tsx';

// The scenes and confetti load in the background, off the first paint: nothing needs them until a boundary.
const Celebration = lazy(() => import('../celebrations/Celebration.tsx').then((m) => ({ default: m.Celebration })));

/** How many recent balls the feed opens with. */
export const OPENING_BALLS = 24;
/** The worker scores an over right after its last ball; this leaves it time before the board is fetched again. */
const REFRESH_AFTER_OVER_MS = 3000;
/** Cheers in the air at once. A six can bring hundreds, and more than this is only noise. */
const MAX_CHEERS = 20;
/** Places on the leaderboard that show beside a name in the chat. */
const BADGE_RANKS = 3;

const TABS = [
  { id: 'feed', label: 'Feed' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
  { id: 'leaderboard', label: 'Leaderboard' },
];
const PREFIX = 'match';

interface PanelProps {
  id: string;
  selected: string;
  className: string;
  wideHidden?: boolean;
  children: ReactNode;
}

/** A tab's panel on a phone. On a wide screen a panel shows whatever the tab, unless `wideHidden`. */
function Panel({ id, selected, className, wideHidden = false, children }: PanelProps) {
  return (
    <div
      id={panelId(PREFIX, id)}
      role="tabpanel"
      aria-labelledby={tabId(PREFIX, id)}
      className={`${id === selected ? 'flex' : 'hidden'} relative min-h-0 flex-col ${wideHidden ? 'lg:hidden' : 'lg:flex'} ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Scoreboard on top. On a phone, tabs for the feed, scorecard, predictions, chat, Ask and the leaderboard; on
 * a wide screen, the feed or the scorecard, with the others beside it.
 */
export function MatchScreen({ matchId, refreshDelayMs = REFRESH_AFTER_OVER_MS }: { matchId: string; refreshDelayMs?: number }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('feed');
  // Tailwind's lg breakpoint, where every panel shows at once and the tabs are hidden.
  const wide = useMediaQuery('(min-width: 64rem)');
  const { data: match } = useMatch(matchId);
  // Wait for the match reply, then open the feed a few balls back. No match yet: new balls only.
  const since = match === undefined ? undefined : match === null ? null : Math.max(0, match.lastSeq - OPENING_BALLS);
  const [cheers, setCheers] = useState<FloatingCheer[]>([]);
  const cheerId = useRef(0);
  const feed = useLiveFeed(matchId, since, {
    onCheer: ({ cheer }) => {
      const id = ++cheerId.current;
      // Only while the chat is on screen: hidden, their animation would never run to its end.
      if (wide || tab === 'chat') setCheers((all) => [...all, { id, cheer }].slice(-MAX_CHEERS));
    },
    onChat: ({ message }) => {
      if (message.matchId === matchId) addChatMessage(queryClient, matchId, message);
    },
    onChatRetracted: ({ matchId: from, id }) => {
      if (from === matchId) removeChatMessage(queryClient, matchId, id);
    },
    onSummary: ({ summary }) => {
      if (summary.matchId === matchId) addSummary(queryClient, matchId, summary);
    },
  });
  const { data: summaries } = useSummaries(matchId);
  const latest = feed.balls.at(-1) ?? null;
  const { data: card, dataUpdatedAt: cardAt } = useScorecard(matchId);
  const boardRef = useRef<HTMLDivElement>(null);

  // Only a ball that arrived live is celebrated, never one replayed on connecting.
  const fresh = latest && latest.seq === feed.freshSeq ? latest : null;
  const moment = useMemo(() => {
    if (!fresh || !match) return null;
    const names = new Map(card?.teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const)) ?? []);
    const battingTeamId = fresh.loop === match.loop && fresh.innings === match.innings ? match.battingTeamId : null;
    return momentOf(fresh, { battingTeamId, teams: match.teams, nameOf: (id) => names.get(id) });
  }, [fresh, match, card]);
  const resultText = match?.complete && latest && match.loop === latest.loop ? (match.result?.text ?? null) : null;

  // A new innings or match changes the batting side and the result, which only the match reply has.
  const needsFreshMatch =
    !!latest && !!match && (latest.inningsComplete || latest.loop !== match.loop || latest.innings !== match.innings);
  useEffect(() => {
    if (needsFreshMatch) void queryClient.invalidateQueries({ queryKey: ['matches'] });
  }, [needsFreshMatch, latest?.seq, queryClient]);

  // The card is fetched again when a batter or bowler changes: after a wicket, an over or an innings.
  // In between, the scoreboard adds live balls to it.
  const lastChange = feed.balls.findLast((b) => b.wicket || b.overComplete || b.inningsComplete)?.seq;
  useEffect(() => {
    if (lastChange !== undefined) void queryClient.invalidateQueries({ queryKey: [SCORECARD_KEY, matchId] });
  }, [lastChange, matchId, queryClient]);

  // Chat and summaries have no replay: after a drop, fetch them again for whatever was missed.
  const wasDown = useRef(false);
  useEffect(() => {
    if (feed.status === 'reconnecting' || feed.status === 'offline') wasDown.current = true;
    else if (feed.status === 'live' && wasDown.current) {
      wasDown.current = false;
      void queryClient.invalidateQueries({ queryKey: [CHAT_KEY, matchId] });
      void queryClient.invalidateQueries({ queryKey: [SUMMARIES_KEY, matchId] });
    }
  }, [feed.status, matchId, queryClient]);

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

  // Announced a little after the last ball, once the worker has scored the final over. Keyed on the finished
  // match, which the feed keeps, so the next match's first ball does not cancel it.
  const [announced, setAnnounced] = useState<{ loop: number; at: string } | null>(null);
  const [closedLoop, setClosedLoop] = useState<number | null>(null);
  const { finished } = feed;
  useEffect(() => {
    if (!finished) return;
    const timer = setTimeout(() => {
      setAnnounced(finished);
      void queryClient.invalidateQueries({ queryKey: [LEADERBOARD_KEY, matchId] });
      void queryClient.invalidateQueries({ queryKey: [PREDICTIONS_KEY, matchId] });
    }, refreshDelayMs);
    return () => clearTimeout(timer);
  }, [finished, matchId, queryClient, refreshDelayMs]);
  const lastLoop = match ? Math.max(announced?.loop ?? 0, match.loop - 1) : null;
  const { data: finalBoard } = useFinalBoard(matchId, lastLoop);
  const lastWinner = finalBoard ? winnerLine(finalBoard) : null;
  const toAnnounce = announced && finalBoard?.loop === announced.loop && closedLoop !== announced.loop ? finalBoard : null;

  const { data: board } = useLeaderboard(matchId);
  const ranks = useMemo(
    () => new Map(board?.leaderboard.filter((e) => e.rank <= BADGE_RANKS && e.points > 0).map((e) => [e.userId, e.rank])),
    [board],
  );
  const notes = useMemo<MatchNote[]>(() => {
    const names = new Map(card?.teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const)) ?? []);
    const fromBalls = notesFrom(feed.balls, (id) => names.get(id));
    if (!announced || !lastWinner || finalBoard?.loop !== announced.loop) return fromBalls;
    return [{ id: `winner-${announced.loop}`, kind: 'winner', text: lastWinner, at: announced.at }, ...fromBalls];
  }, [feed.balls, card, announced, lastWinner, finalBoard]);

  const { data: list } = useMatches(30_000);
  if (match === null && list && list.matches.length > 0) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-6xl flex-col items-start gap-3 p-4">
        <h1 className="text-lg font-semibold">There is no such match</h1>
        <Link to="/" className="flex min-h-11 items-center font-semibold underline underline-offset-2">
          See the live matches
        </Link>
      </main>
    );
  }

  return (
    <div className="mx-auto flex h-dvh max-w-6xl flex-col">
      <header className="flex min-h-11 shrink-0 items-center justify-between gap-4 px-4">
        <h1 className="font-board text-2xl font-bold tracking-tight">
          <Link to="/" className="flex min-h-11 items-center">
            Krikbuzz
          </Link>
        </h1>
        <AccountMenu page="match" />
      </header>
      <MatchSwitcher matchId={matchId} latest={latest} />
      {/* Offline, the newer of the last live ball and the scorecard, which may be a saved copy from an earlier visit. */}
      <ConnectionBanner status={feed.status} lastBallAt={Math.max(feed.lastBallAt ?? 0, cardAt) || null} />
      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[1fr_22rem] lg:gap-8 lg:px-4 lg:pb-4">
        {/* On a phone the feed and scorecard panels are in this column and the others are outside it. It grows
            only for those two: growing beside another panel halves the height, and the board spills over that panel. */}
        <div className={`flex flex-col lg:min-h-0 lg:flex-1 ${tab === 'feed' || tab === 'scorecard' ? 'min-h-0 flex-1' : 'flex-none'}`}>
          <div className="shrink-0 px-3 pt-1 pb-1 sm:px-4 sm:pb-3 lg:px-0">
            <div ref={boardRef} className="relative overflow-hidden rounded-md bg-board text-chalk">
              <Scoreboard matchId={matchId} latest={latest} thisOver={currentOver(feed.balls)} balls={feed.balls} compact={tab === 'chat' || tab === 'scorecard'} />
              <Suspense fallback={null}>
                <Celebration moment={moment} resultText={resultText} anchor={boardRef} />
              </Suspense>
            </div>
          </div>
          <TabList label="Match" tabs={TABS} selected={tab} onSelect={setTab} idPrefix={PREFIX} className="lg:hidden" />
          {/* The wide screen's choice for this column. The other panels are always beside it. */}
          <div role="group" aria-label="Show below the score" className="hidden shrink-0 gap-6 border-b border-rule px-4 lg:mb-2 lg:flex">
            {[
              { label: 'Ball by ball', to: 'feed', on: tab !== 'scorecard' },
              { label: 'Full scorecard', to: 'scorecard', on: tab === 'scorecard' },
            ].map(({ label, to, on }) => (
              <button
                key={to}
                type="button"
                aria-pressed={on}
                onClick={() => setTab(to)}
                className={`-mb-px min-h-11 border-b-2 font-semibold ${on ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <Panel id="scorecard" selected={tab} wideHidden={tab !== 'scorecard'} className="flex-1 overflow-y-auto px-4 pt-3 pb-6">
            <ScorecardPanel matchId={matchId} balls={feed.balls} />
          </Panel>
          <Panel id="feed" selected={tab} wideHidden={tab === 'scorecard'} className="flex-1">
            <div className="flex items-center justify-between gap-2 px-4">
              <div className="ml-auto flex items-start gap-2">
                <Announcer ball={latest} />
                {/* A match that has just ended: alerts are for the next one. */}
                <WicketAlerts matchId={matchId} currentLoop={match ? (match.complete ? match.loop + 1 : match.loop) : undefined} />
              </div>
            </div>
            <InningsSummaryCard summary={summaries?.summaries[0]} />
            <Feed balls={feed.balls} status={feed.status} active={tab === 'feed' || (wide && tab !== 'scorecard')} />
          </Panel>
        </div>
        <div className="contents lg:relative lg:flex lg:min-h-0 lg:flex-col lg:divide-y lg:divide-rule lg:overflow-y-auto">
          <Panel id="predict" selected={tab} className="flex-1 overflow-y-auto p-4 lg:flex-none lg:overflow-visible lg:px-0 lg:pt-0 lg:pb-6">
            <PredictPanel matchId={matchId} match={match} latest={latest} />
          </Panel>
          <Panel id="chat" selected={tab} className="flex-1 overflow-y-auto p-4 lg:flex-none lg:overflow-visible lg:px-0 lg:py-6">
            <ChatPanel
              matchId={matchId}
              signInHere={!wide && tab === 'chat'}
              active={wide || tab === 'chat'}
              notes={notes}
              ranks={ranks}
              cheers={cheers}
              onCheerDone={(id) => setCheers((all) => all.filter((c) => c.id !== id))}
              battingTeam={match?.teams.find((t) => t.id === match.battingTeamId)?.shortName}
            />
          </Panel>
          <Panel id="ask" selected={tab} className="flex-1 overflow-y-auto p-4 lg:flex-none lg:overflow-visible lg:px-0 lg:py-6">
            <AskPanel matchId={matchId} signInHere={!wide && tab === 'ask'} />
          </Panel>
          <Panel id="leaderboard" selected={tab} className="flex-1 overflow-y-auto p-4 lg:flex-none lg:overflow-visible lg:px-0 lg:py-6">
            <Leaderboard matchId={matchId} currentLoop={match?.loop} lastWinner={lastWinner} />
          </Panel>
        </div>
      </div>
      {toAnnounce && <WinnerCard board={toAnnounce} onClose={() => setClosedLoop(toAnnounce.loop)} />}
    </div>
  );
}
