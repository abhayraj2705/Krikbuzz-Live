import { type BallMessage, BUCKETS, type MatchListItem, type PredictionView } from '@krikbuzz/contracts';
import { ApiError } from '../../shared/api/http.ts';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { AuthForm } from '../auth/AuthForm.tsx';
import { useAuth } from '../auth/auth-context.ts';
import { useMyPredictions, usePredict } from './api.ts';
import { ballRange, nextOverFrom, sameOver } from './next-over.ts';

const overName = (p: { innings: number; over: number }) => `over ${p.over}${p.innings === 2 ? ' (2nd innings)' : ''}`;

function outcome(p: PredictionView): string {
  if (p.status === 'void') return 'over not bowled';
  if (p.status === 'accepted' || p.points === null) return 'waiting for the over';
  return p.points > 0 ? `+${p.points} points` : '0 points';
}

function errorText(error: Error, over: number): string {
  if (error instanceof ApiError && error.code === 'OVER_LOCKED') {
    return `Over ${over} has started, so picks for it are closed. Try the next one.`;
  }
  if (error instanceof ApiError && error.code === 'ALREADY_PREDICTED') return 'You have already picked for this over.';
  return error.message;
}

function RecentPicks({ picks }: { picks: PredictionView[] }) {
  if (picks.length === 0) {
    return <p className="text-sm text-muted">No picks yet. Your results appear here after each over.</p>;
  }
  return (
    <ul aria-label="Your picks" className="flex flex-col divide-y divide-rule text-sm">
      {picks.slice(0, 8).map((p) => (
        <li key={`${p.loop}-${p.innings}-${p.over}`} className="flex justify-between gap-3 py-2">
          <span>{`Over ${p.over}${p.innings === 2 ? ' (2nd innings)' : ''}: ${p.bucket} runs`}</span>
          <span className={p.points ? 'font-semibold text-ink' : 'text-muted'}>{outcome(p)}</span>
        </li>
      ))}
    </ul>
  );
}

interface PredictPanelProps {
  matchId: string;
  match: MatchListItem | null | undefined;
  latest: BallMessage | null;
}

/** Predict the runs in the next over: three big buttons, one tap, about 15 s to choose. */
export function PredictPanel({ matchId, match, latest }: PredictPanelProps) {
  const { user } = useAuth();
  const mine = useMyPredictions(matchId);
  const predict = usePredict(matchId);

  if (!user) {
    return (
      <AuthForm intro="Log in to predict the runs in each over. 10 points for the right range, 3 for the one next to it." />
    );
  }
  if (!match) {
    return <p className="text-muted">Predictions open when the match starts.</p>;
  }

  const { key, ballsUntilLock } = nextOverFrom(match, latest);
  const picked =
    mine.data?.predictions.find((p) => sameOver(p, key)) ??
    (predict.data && sameOver(predict.data.prediction, key) ? predict.data.prediction : undefined);
  const error = predict.error && predict.variables && sameOver(predict.variables, key) ? predict.error : null;
  const nextMatch = key.loop > match.loop;

  return (
    <section aria-labelledby="predict-title" className="flex flex-col gap-4">
      <div>
        <h2 id="predict-title" className="text-lg font-semibold">
          {`Predict ${overName(key)}`}
        </h2>
        <p className="text-sm text-muted">
          {nextMatch ? 'The first over of the next match.' : `Balls ${ballRange(key.over)}.`}
        </p>
        <p className="text-sm font-semibold">
          {ballsUntilLock === 1 ? 'Closes with the next ball.' : `Closes in ${ballsUntilLock} balls.`}
        </p>
      </div>

      <div role="group" aria-label={`Runs in over ${key.over}`} className="grid grid-cols-3 gap-2">
        {BUCKETS.map((bucket) => {
          const chosen = picked?.bucket === bucket;
          return (
            <button
              key={bucket}
              type="button"
              aria-pressed={chosen}
              disabled={!!picked || predict.isPending}
              onClick={() => predict.mutate({ ...key, bucket })}
              className={`flex min-h-16 flex-col items-center justify-center rounded-sm border disabled:cursor-default ${
                chosen
                  ? 'border-board bg-board text-chalk'
                  : 'border-muted/40 bg-white text-ink enabled:hover:border-ink disabled:opacity-50'
              }`}
            >
              <span className="font-board text-3xl leading-none font-semibold">{bucket}</span>
              <span className="text-xs">runs</span>
            </button>
          );
        })}
      </div>

      {picked && (
        <p className="text-sm">{`You picked ${picked.bucket} for over ${key.over}. Locked in: results after the over.`}</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-leather">
          {errorText(error, key.over)}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Your recent picks</h3>
        {mine.isPending ? <Skeleton className="h-16 w-full" /> : <RecentPicks picks={mine.data?.predictions ?? []} />}
      </div>
    </section>
  );
}
