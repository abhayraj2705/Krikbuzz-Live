import { expect, it } from 'vitest';
import { nextDeadline, runForever } from './tick-loop.ts';

it('keeps to absolute deadlines and never bowls a catch-up burst', () => {
  expect(nextDeadline(0, 40, 2500)).toBe(2500);
  expect(nextDeadline(2500, 9000, 2500)).toBe(9000);
});

it('ticks on time against a fake clock, and stops when asked', async () => {
  let now = 0;
  const ticks: number[] = [];
  const stop = new AbortController();
  await runForever(
    () => {
      ticks.push(now);
      now += ticks.length === 2 ? 4000 : 30; // the second tick is late
      if (ticks.length === 4) stop.abort();
      return Promise.resolve();
    },
    { tickMs: 2500, now: () => now, sleep: (ms) => {
        now += ms;
        return Promise.resolve();
      }, signal: stop.signal },
  );
  expect(ticks).toEqual([0, 2500, 6500, 9000]);
});
