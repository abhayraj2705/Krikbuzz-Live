import { expect, it } from 'vitest';
import { createRateLimit } from './rate-limit.ts';

it('allows max uses per key per window, then resets, and forgets old keys', () => {
  let now = 0;
  const limit = createRateLimit({ max: 2, windowMs: 1000, now: () => now });
  expect([limit.take('a'), limit.take('a'), limit.take('a')]).toEqual([true, true, false]);
  expect(limit.take('b')).toBe(true);
  now = 999;
  expect(limit.take('a')).toBe(false);
  now = 1000;
  expect(limit.take('a')).toBe(true);
  expect(limit.size).toBe(1);
});
