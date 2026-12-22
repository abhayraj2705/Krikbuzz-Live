import type { BallMessage } from '@krikbuzz/contracts';
import { useState } from 'react';
import { announcement } from './feed-state.ts';

const STORAGE_KEY = 'krikbuzz.announceEveryBall';

function readChoice(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false; // storage can be blocked
  }
}

/**
 * The one line a screen reader hears. A ball arrives every 2.5 s, so by default it reads only wickets,
 * over ends and the result. The fan can ask for every ball.
 */
export function Announcer({ ball }: { ball: BallMessage | null }) {
  const [everyBall, setEveryBall] = useState(readChoice);

  const toggle = (on: boolean) => {
    setEveryBall(on);
    try {
      localStorage.setItem(STORAGE_KEY, String(on));
    } catch {
      // the choice lasts for this visit only
    }
  };

  return (
    <>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-300">
        <input
          type="checkbox"
          checked={everyBall}
          onChange={(e) => toggle(e.target.checked)}
          className="size-5 accent-sky-500"
        />
        Announce every ball
      </label>
      <p role="status" aria-live="polite" className="sr-only">
        {ball ? (announcement(ball, everyBall) ?? '') : ''}
      </p>
    </>
  );
}
