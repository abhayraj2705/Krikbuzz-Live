/** The next ball is due one interval after the last deadline, or now if that has passed: never a catch-up burst. */
export const nextDeadline = (deadline: number, now: number, tickMs: number) => Math.max(deadline + tickMs, now);

interface LoopOptions {
  tickMs: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  signal: AbortSignal;
}

/** Calls tick against absolute deadlines, one at a time, until the signal aborts. */
export async function runForever(tick: () => Promise<unknown>, { tickMs, now, sleep, signal }: LoopOptions) {
  let deadline = now();
  while (!signal.aborted) {
    await sleep(Math.max(0, deadline - now()));
    if (signal.aborted) break;
    await tick();
    deadline = nextDeadline(deadline, now(), tickMs);
  }
}
