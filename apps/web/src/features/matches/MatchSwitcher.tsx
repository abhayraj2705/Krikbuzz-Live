import type { BallMessage } from '@krikbuzz/contracts';
import { Link } from '../../shared/routing/Link.tsx';
import { matchPath } from '../../shared/routing/navigation.ts';
import { useMatches } from './api.ts';

const REFRESH_MS = 10_000;

const chip = 'flex min-h-11 items-center gap-1.5 border-b-2 px-2.5 text-sm whitespace-nowrap';

/** The other live matches, one tap away, with their scores. Hidden when there is only one match. */
export function MatchSwitcher({ matchId, latest }: { matchId: string; latest: BallMessage | null }) {
  const { data } = useMatches(REFRESH_MS);
  const matches = data?.matches ?? [];
  if (matches.length < 2) return null;
  return (
    <nav aria-label="Live matches" className="shrink-0 overflow-x-auto px-1.5 [scrollbar-width:none] lg:px-2">
      <ul className="flex">
        <li>
          <Link to="/" className={`${chip} border-transparent font-semibold text-muted hover:text-ink`}>
            All
          </Link>
        </li>
        {matches.map((match) => {
          const here = match.id === matchId;
          // The open match has a live feed, so its score here never trails the scoreboard's.
          const live = here && latest && latest.loop === match.loop && latest.innings === match.innings && latest.seq > match.lastSeq;
          const score = live ? latest.score : match.score;
          const batting = match.teams.find((t) => t.id === match.battingTeamId);
          const other = match.teams.find((t) => t.id !== match.battingTeamId);
          return (
            <li key={match.id}>
              <Link
                to={matchPath(match.id)}
                aria-current={here ? 'page' : undefined}
                className={`${chip} ${here ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'}`}
              >
                <span className="font-semibold">{batting?.shortName}</span>
                <span className="font-board text-base font-semibold">{`${score.runs}/${score.wickets}`}</span>
                <span>{`v ${other?.shortName ?? ''}`}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
