import type { BallMessage, MatchListItem, Score } from '@krikbuzz/contracts';
import { ErrorState } from '../../shared/ui/ErrorState.tsx';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { BallBadge } from '../feed/BallBadge.tsx';
import { useMatch } from './api.ts';

const BALLS_IN_INNINGS = 120;

function chaseLine(score: Score): string | null {
  if (score.target === null) return null;
  return `Need ${score.target - score.runs} from ${BALLS_IN_INNINGS - score.legalBalls} balls`;
}

interface ScoreboardProps {
  matchId: string;
  /** The newest ball from the live feed. Used when it is newer than the match reply and in the same innings. */
  latest?: BallMessage | null;
  /** The balls of the current over, from the live feed. */
  thisOver?: BallMessage[];
}

/** The live ball's score, if it carries on from the match reply. A new innings waits for the reply, which names the batting side. */
function liveScore(match: MatchListItem, latest: BallMessage | null): Score {
  const carriesOn = latest && latest.loop === match.loop && latest.innings === match.innings && latest.seq > match.lastSeq;
  return carriesOn ? latest.score : match.score;
}

function ThisOver({ balls }: { balls: BallMessage[] }) {
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="text-xs text-slate-400">This over</span>
      <ol aria-label="This over" className="flex flex-wrap gap-1.5">
        {balls.map((ball) => (
          <li key={ball.seq}>
            <BallBadge ball={ball} />
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Scoreboard({ matchId, latest = null, thisOver = [] }: ScoreboardProps) {
  const { data: match, isPending, isError, refetch } = useMatch(matchId);

  if (isPending) {
    return (
      <div role="status" aria-label="Loading the score" className="flex flex-col gap-2 p-4">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-4 w-48" />
      </div>
    );
  }
  if (isError) {
    return <ErrorState message="We couldn't load the score." onRetry={() => void refetch()} />;
  }
  if (!match) {
    return <p className="p-4 text-slate-300">The match hasn't started yet. It will appear here on the first ball.</p>;
  }

  const batting = match.teams.find((t) => t.id === match.battingTeamId);
  const score = liveScore(match, latest);
  const chase = chaseLine(score);
  const over = thisOver.filter((b) => b.loop === match.loop && b.innings === match.innings);
  return (
    <section aria-label="Scoreboard" className="flex flex-col gap-1 p-4">
      <h2 className="text-sm font-medium text-slate-400">{match.name}</h2>
      <p className="flex items-baseline gap-3">
        <span className="text-lg font-semibold text-slate-200">{batting?.shortName}</span>
        <span className="text-4xl font-bold tabular-nums">{`${score.runs}/${score.wickets}`}</span>
        <span className="text-slate-300 tabular-nums">{`${score.overs} overs`}</span>
      </p>
      <p className="text-sm text-slate-300 tabular-nums">{`Run rate ${score.runRate}`}</p>
      {match.complete && match.result ? (
        <p className="font-medium text-amber-300">{match.result.text}</p>
      ) : (
        chase && <p className="font-medium text-amber-300">{chase}</p>
      )}
      {over.length > 0 && <ThisOver balls={over} />}
    </section>
  );
}
