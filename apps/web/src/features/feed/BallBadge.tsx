import type { BallMessage } from '@krikbuzz/contracts';
import { ballLabel } from './feed-state.ts';

function badgeStyle(ball: BallMessage): string {
  if (ball.wicket) return 'bg-red-600 text-white';
  if (ball.batRuns === 6) return 'bg-violet-600 text-white';
  if (ball.batRuns === 4) return 'bg-emerald-600 text-white';
  return 'bg-slate-700 text-slate-100';
}

/** A round scorebook label for one ball: 0, 4, 6, W, Wd and so on. */
export function BallBadge({ ball }: { ball: BallMessage }) {
  return (
    <span
      className={`flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-1.5 text-sm font-bold ${badgeStyle(ball)}`}
    >
      {ballLabel(ball)}
    </span>
  );
}
