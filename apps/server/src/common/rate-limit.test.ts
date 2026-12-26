import { describe, expect, it } from 'vitest';
import { createRateLimit, createSlidingRateLimit } from './rate-limit.ts';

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

describe('createSlidingRateLimit', () => {
  it('allows max uses in any window, counted back from now', () => {
    let now = 0;
    const limit = createSlidingRateLimit({ max: 5, windowMs: 10_000, now: () => now });
    for (let i = 0; i < 5; i++) expect(limit.take('a')).toBe(true);
    expect(limit.take('a')).toBe(false);
    expect(limit.take('b')).toBe(true);
    now = 9_999;
    expect(limit.take('a')).toBe(false);
    now = 10_000; // all five have left the window
    for (let i = 0; i < 5; i++) expect(limit.take('a')).toBe(true);
    expect(limit.take('a')).toBe(false);
  });

  it('lets no burst through across the edge of a window', () => {
    let now = 0;
    const limit = createSlidingRateLimit({ max: 5, windowMs: 10_000, now: () => now });
    expect(limit.take('a')).toBe(true);
    now = 9_000;
    for (let i = 0; i < 4; i++) expect(limit.take('a')).toBe(true);
    now = 10_500; // the first use has left the window, the other four have not
    expect(limit.take('a')).toBe(true);
    expect(limit.take('a')).toBe(false);
  });

  it('does not count refused uses, and forgets quiet keys', () => {
    let now = 0;
    const limit = createSlidingRateLimit({ max: 1, windowMs: 1000, now: () => now });
    limit.take('a');
    now = 500;
    expect(limit.take('a')).toBe(false);
    now = 1000;
    expect(limit.take('a')).toBe(true); // the refused use at 500 did not count
    limit.take('b');
    now = 5000;
    limit.take('c');
    expect(limit.size).toBe(1);
  });
});
