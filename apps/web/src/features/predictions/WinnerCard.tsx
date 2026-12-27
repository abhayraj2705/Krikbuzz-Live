import type { LeaderboardReply } from '@krikbuzz/contracts';
import { useEffect, useEffectEvent } from 'react';
import { useAuth } from '../auth/auth-context.ts';
import { namesOf, winnersOf } from './winner.ts';

/** Long enough to read, and to outlast the result scene it opens over. */
export const WINNER_CARD_MS = 15_000;

/**
 * Announces who won a finished match's leaderboard: the winner, the top three and where the fan came. Not a
 * modal, because the next match is already on; it closes by itself, and the Leaderboard tab keeps the winner.
 */
export function WinnerCard({ board, onClose }: { board: LeaderboardReply; onClose: () => void }) {
  const { user } = useAuth();
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const timer = setTimeout(() => close(), WINNER_CARD_MS);
    return () => clearTimeout(timer);
  }, [board.loop]);

  const winners = winnersOf(board);
  const iWon = winners.some((w) => w.userId === user?.id);
  const podium = board.leaderboard.filter((e) => e.points > 0).slice(0, 3);
  const { me } = board;
  return (
    <section
      role="status"
      aria-label="Leaderboard winner"
      className="fixed inset-x-3 bottom-3 z-60 mx-auto flex max-w-md flex-col gap-3 rounded-md border-2 border-boundary bg-page p-4 text-ink shadow-xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{`Match ${board.loop} leaderboard`}</p>
          {winners.length > 0 ? (
            <p className="font-board text-3xl leading-tight font-bold">
              <span aria-hidden="true">🏆 </span>
              {iWon && winners.length === 1 ? 'You won!' : `${namesOf(winners)} ${winners.length === 1 ? 'wins' : 'share the win'}!`}
            </p>
          ) : (
            <p className="text-lg font-semibold">No winner this time</p>
          )}
        </div>
        <button type="button" onClick={onClose} className="-mt-2 -mr-2 min-h-11 shrink-0 px-2 text-sm underline underline-offset-2">
          Close
        </button>
      </div>
      {winners.length === 0 ? (
        <p className="text-sm text-muted">No one picked up a point. Predict the overs of the next match to win it.</p>
      ) : (
        <ol className="flex flex-col divide-y divide-rule">
          {podium.map((e) => (
            <li key={e.userId} className="flex items-baseline gap-3 py-1.5">
              <span className="w-5 font-board text-lg text-muted">{e.rank}</span>
              <span className="min-w-0 flex-1 truncate font-medium">
                {e.name}
                {e.userId === user?.id && <span className="ml-1 text-sm font-normal text-muted">(you)</span>}
              </span>
              <span className="font-board text-xl font-semibold">{`${e.points} pts`}</span>
            </li>
          ))}
        </ol>
      )}
      {me && winners.length > 0 && !podium.some((e) => e.userId === me.userId) && (
        <p className="text-sm font-medium">{`You finished number ${me.rank}, with ${me.points} points.`}</p>
      )}
    </section>
  );
}
