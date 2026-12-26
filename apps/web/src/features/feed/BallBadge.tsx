import type { BallMessage } from '@krikbuzz/contracts';
import { ballLabel } from './feed-state.ts';

export type BallKind = 'wicket' | 'six' | 'four' | 'extra' | 'runs' | 'dot';

/** What sort of ball this was, for colour. A wicket beats everything; runs off a no-ball still count as a four or six. */
export function kindOf(ball: BallMessage): BallKind {
  if (ball.wicket) return 'wicket';
  if (ball.batRuns === 6) return 'six';
  if (ball.batRuns === 4) return 'four';
  if (ball.extraType === 'wide' || ball.extraType === 'noball') return 'extra';
  return ball.runs > 0 ? 'runs' : 'dot';
}

/** Red for a wicket and gold for a boundary, a six filled and a four outlined. Everything else stays plain. */
const STYLE: Record<'board' | 'page', Record<BallKind, string>> = {
  board: {
    wicket: 'bg-leather text-chalk',
    six: 'bg-boundary text-ink',
    four: 'bg-board-deep text-boundary ring-2 ring-inset ring-boundary',
    extra: 'bg-board-deep text-chalk-dim',
    runs: 'bg-board-deep text-chalk',
    dot: 'bg-board-deep text-chalk-dim',
  },
  page: {
    wicket: 'bg-leather text-white',
    six: 'bg-boundary text-ink',
    four: 'bg-white text-ink ring-2 ring-inset ring-boundary',
    extra: 'bg-white text-muted ring-1 ring-inset ring-rule',
    runs: 'bg-white text-ink ring-1 ring-inset ring-rule',
    dot: 'text-muted ring-1 ring-inset ring-rule',
  },
};

/** A scorebook label for one ball, on a small plate: 0, 4, 6, W, Wd and so on. */
export function BallBadge({ ball, tone = 'page' }: { ball: BallMessage; tone?: 'board' | 'page' }) {
  return (
    <span
      className={`flex h-8 min-w-8 shrink-0 items-center justify-center rounded-sm px-1 font-board text-lg leading-none font-semibold ${STYLE[tone][kindOf(ball)]}`}
    >
      {ballLabel(ball)}
    </span>
  );
}
