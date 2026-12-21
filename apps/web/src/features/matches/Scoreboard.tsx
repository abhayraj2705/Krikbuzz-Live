import type { MatchListItem } from '@krikbuzz/contracts';
import { ErrorState } from '../../shared/ui/ErrorState.tsx';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { useMatch } from './api.ts';

const BALLS_IN_INNINGS = 120;

function chaseLine({ score }: MatchListItem): string | null {
  if (score.target === null) return null;
  return `Need ${score.target - score.runs} from ${BALLS_IN_INNINGS - score.legalBalls} balls`;
}

export function Scoreboard({ matchId }: { matchId: string }) {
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
  const chase = chaseLine(match);
  return (
    <section aria-label="Scoreboard" className="flex flex-col gap-1 p-4">
      <h2 className="text-sm font-medium text-slate-400">{match.name}</h2>
      <p className="flex items-baseline gap-3">
        <span className="text-lg font-semibold text-slate-200">{batting?.shortName}</span>
        <span className="text-4xl font-bold tabular-nums">{`${match.score.runs}/${match.score.wickets}`}</span>
        <span className="text-slate-300 tabular-nums">{`${match.score.overs} overs`}</span>
      </p>
      <p className="text-sm text-slate-300 tabular-nums">{`Run rate ${match.score.runRate}`}</p>
      {match.complete && match.result ? (
        <p className="font-medium text-amber-300">{match.result.text}</p>
      ) : (
        chase && <p className="font-medium text-amber-300">{chase}</p>
      )}
    </section>
  );
}
