import type { MatchListItem } from '@krikbuzz/contracts';
import { Link } from '../../shared/routing/Link.tsx';
import { matchPath } from '../../shared/routing/navigation.ts';
import { ErrorState } from '../../shared/ui/ErrorState.tsx';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { AccountMenu } from '../auth/AccountMenu.tsx';
import { useMatches } from './api.ts';
import { sideScore, situationText, stageText } from './match-text.ts';

/** About a ball: the list has no live feed of its own. */
const REFRESH_MS = 3000;

function MatchCard({ match }: { match: MatchListItem }) {
  return (
    <Link
      to={matchPath(match.id)}
      className="flex h-full flex-col gap-3 rounded-md border border-rule bg-white p-4 hover:border-ink"
    >
      <span className="flex items-center gap-3 text-sm text-muted">
        {match.complete ? (
          <span className="font-semibold text-ink">Result</span>
        ) : (
          <span className="flex items-center gap-1.5 font-semibold text-ink">
            <span aria-hidden="true" className="live-dot size-2 rounded-full bg-leather" />
            Live
          </span>
        )}
        <span>{stageText(match)}</span>
      </span>
      <span className="flex flex-col gap-1">
        {match.teams.map((team) => {
          const score = sideScore(match, team.id);
          const batting = team.id === match.battingTeamId && !match.complete;
          return (
            <span key={team.id} className={`flex items-baseline justify-between gap-3 ${batting ? 'font-semibold' : 'text-muted'}`}>
              <span className="truncate">{team.name}</span>
              {score ? (
                <span className="flex shrink-0 items-baseline gap-1.5 font-board">
                  <span className="text-2xl leading-none font-semibold">{score.runs}</span>
                  {score.overs && <span className="text-lg leading-none text-muted">{`(${score.overs})`}</span>}
                </span>
              ) : (
                <span className="shrink-0 text-sm font-normal">Yet to bat</span>
              )}
            </span>
          );
        })}
      </span>
      <span className="mt-auto border-t border-rule pt-3 text-sm font-medium">{situationText(match)}</span>
    </Link>
  );
}

/** The home page: every match being played now. Tap one to open it. */
export function MatchesScreen() {
  const { data, isPending, isError, refetch } = useMatches(REFRESH_MS);
  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-4 px-4 pb-8">
      <header className="flex min-h-14 items-center justify-between gap-4">
        <h1 className="font-board text-2xl font-bold tracking-tight">Krikbuzz</h1>
        <AccountMenu page="matches" />
      </header>
      <main className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Live matches</h2>
        {isPending ? (
          <div role="status" aria-label="Loading the matches" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-40 w-full" />
            ))}
          </div>
        ) : isError && !data ? (
          <ErrorState message="We couldn't load the matches. Check your connection, then try again." onRetry={() => void refetch()} />
        ) : data.matches.length === 0 ? (
          <p className="text-muted">No match is on just now. Matches appear here with their first ball.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.matches.map((match) => (
              <li key={match.id}>
                <MatchCard match={match} />
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
