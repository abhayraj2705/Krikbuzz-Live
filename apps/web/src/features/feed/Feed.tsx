import type { BallMessage } from '@krikbuzz/contracts';
import { useLayoutEffect, useRef, useState } from 'react';
import type { FeedStatus } from '../../shared/realtime/feed-connection.ts';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { BallBadge, kindOf } from './BallBadge.tsx';

/** Within this many pixels of the bottom counts as "at the bottom". */
const BOTTOM_SLACK_PX = 48;

function BallRow({ ball }: { ball: BallMessage }) {
  const kind = kindOf(ball);
  const notable = kind === 'wicket' || kind === 'six' || kind === 'four';
  return (
    <li className="flex flex-col">
      <div className={`flex items-start gap-3 border-l-4 py-3 pr-1 pl-3 ${kind === 'wicket' ? 'border-leather' : 'border-transparent'}`}>
        <span className="w-10 shrink-0 pt-1 font-board text-lg leading-none text-muted">{ball.overText}</span>
        <BallBadge ball={ball} />
        <p className={`max-w-[65ch] pt-0.5 ${notable ? 'font-semibold' : ''}`}>
          {ball.commentary}
          {ball.commentarySource === 'live' && (
            <span className="ml-2 text-xs font-normal text-muted" title="Written live by AI">
              <span aria-hidden="true">AI</span>
              <span className="sr-only">(AI commentary)</span>
            </span>
          )}
        </p>
      </div>
      {ball.overComplete && (
        <p className="mt-1 mb-2 border-t border-rule pt-2 pl-4 text-sm text-muted tabular-nums">
          {`End of over ${ball.over}: ${ball.overRuns} ${ball.overRuns === 1 ? 'run' : 'runs'}, ${ball.score.runs}/${ball.score.wickets}`}
        </p>
      )}
    </li>
  );
}

/**
 * Ball-by-ball commentary, oldest at the top. Follows new balls while the fan is at the bottom; once they
 * scroll up it stays put and offers a button instead. Deliberately not a live region: see Announcer.
 */
interface FeedProps {
  balls: BallMessage[];
  status: FeedStatus;
  /** False while its tab is hidden. A hidden box cannot scroll, so it catches up when shown again. */
  active?: boolean;
}

export function Feed({ balls, status, active = true }: FeedProps) {
  const boxRef = useRef<HTMLElement>(null);
  const [pinned, setPinned] = useState(true);
  const [seenSeq, setSeenSeq] = useState(0);
  const lastSeq = balls.at(-1)?.seq ?? 0;

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box && pinned && active) box.scrollTop = box.scrollHeight;
  }, [lastSeq, pinned, active]);

  const onScroll = () => {
    const box = boxRef.current;
    if (!box) return;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight <= BOTTOM_SLACK_PX;
    // Leaving the bottom, or reaching it: everything up to now counts as seen.
    if (atBottom || pinned) setSeenSeq(lastSeq);
    setPinned(atBottom);
  };

  const jumpToNewest = () => {
    const box = boxRef.current;
    if (box) {
      box.scrollTop = box.scrollHeight;
      box.focus(); // the button is about to disappear: keep keyboard focus in the feed
    }
    setSeenSeq(lastSeq);
    setPinned(true);
  };

  const unseen = pinned ? 0 : balls.filter((b) => b.seq > seenSeq).length;

  if (balls.length === 0 && status === 'connecting') {
    return (
      <div role="status" aria-label="Loading the feed" className="flex flex-col gap-4 p-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="h-6 w-10" />
            <Skeleton className="size-8" />
            <Skeleton className="h-7 flex-1" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <section
        ref={boxRef}
        aria-label="Ball by ball"
        // Scrollable, so keyboard users must be able to reach it.
        tabIndex={0}
        onScroll={onScroll}
        // Relative, so the sr-only labels inside are clipped by this box and cannot stretch the page.
        className="relative min-h-0 flex-1 overflow-y-auto pb-4 focus-visible:-outline-offset-2"
      >
        {balls.length === 0 ? (
          <p className="px-4 py-6 text-muted">Each ball appears here as it is bowled, with a line of commentary.</p>
        ) : (
          <ol>
            {balls.map((ball) => (
              <BallRow key={ball.seq} ball={ball} />
            ))}
          </ol>
        )}
      </section>
      {unseen > 0 && (
        <button
          type="button"
          onClick={jumpToNewest}
          className="absolute bottom-4 left-1/2 min-h-11 -translate-x-1/2 rounded-sm bg-ink px-5 font-semibold text-page"
        >
          {unseen === 1 ? '1 new ball' : `${unseen} new balls`}
        </button>
      )}
    </div>
  );
}
