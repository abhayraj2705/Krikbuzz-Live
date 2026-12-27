import type { LeaderboardEntry } from '@krikbuzz/contracts';
import { ErrorState } from '../../shared/ui/ErrorState.tsx';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { useLeaderboard } from './api.ts';

function Row({ entry, isMe }: { entry: LeaderboardEntry; isMe: boolean }) {
  return (
    <tr aria-current={isMe ? 'true' : undefined} className={`border-t border-rule ${isMe ? 'bg-white font-semibold' : ''}`}>
      <td className="w-12 py-2 pl-2 font-board text-lg text-muted">{entry.rank}</td>
      <td className="py-2">
        {entry.name}
        {isMe && <span className="ml-1 text-sm font-normal text-muted">(you)</span>}
      </td>
      <td className="py-2 pr-2 text-right font-board text-xl font-semibold">{entry.points}</td>
    </tr>
  );
}

interface LeaderboardProps {
  matchId: string;
  currentLoop: number | undefined;
  /** Who won the last match's board, in one line. */
  lastWinner?: string | null;
}

/** Points for this match's predictions. Refreshed after each over by the match screen. */
export function Leaderboard({ matchId, currentLoop, lastWinner = null }: LeaderboardProps) {
  const { data, isPending, isError, refetch } = useLeaderboard(matchId);

  if (isPending) {
    return (
      <div role="status" aria-label="Loading the leaderboard" className="flex flex-col gap-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    );
  }
  if (isError) return <ErrorState message="We couldn't load the leaderboard." onRetry={() => void refetch()} />;

  const { leaderboard, me } = data;
  const lastMatch = currentLoop !== undefined && data.loop < currentLoop;
  const meBelow = me && !leaderboard.some((e) => e.userId === me.userId);

  return (
    <section aria-labelledby="leaderboard-title" className="flex flex-col gap-2">
      <h2 id="leaderboard-title" className="text-lg font-semibold">
        Leaderboard
      </h2>
      {lastWinner && (
        <p className="rounded-sm border-l-4 border-boundary bg-white px-3 py-2 text-sm font-medium">
          <span aria-hidden="true">🏆 </span>
          {`${lastWinner}.`}
        </p>
      )}
      {lastMatch && (
        <p className="text-sm text-muted">From the last match, until this one's first over is scored.</p>
      )}
      {leaderboard.length === 0 ? (
        <p className="text-muted">No one is on the board yet. Predict the next over to get on the board.</p>
      ) : (
        <table className="w-full text-left">
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="py-1 pl-2 font-medium">
                Rank
              </th>
              <th scope="col" className="py-1 font-medium">
                Fan
              </th>
              <th scope="col" className="py-1 pr-2 text-right font-medium">
                Points
              </th>
            </tr>
          </thead>
          <tbody>
            {leaderboard.map((entry) => (
              <Row key={entry.userId} entry={entry} isMe={entry.userId === me?.userId} />
            ))}
            {meBelow && <Row entry={me} isMe />}
          </tbody>
        </table>
      )}
    </section>
  );
}
