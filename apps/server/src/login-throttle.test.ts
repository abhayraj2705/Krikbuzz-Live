import { expect, it } from 'vitest';
import { LoginThrottle } from './login-throttle.ts';

it('blocks at the limit, per email, until the window ends', () => {
  let now = 0;
  const throttle = new LoginThrottle({ max: 2, windowMs: 1000, now: () => now });
  throttle.fail('a');
  expect(throttle.blocked('a')).toBe(false);
  throttle.fail('a');
  expect(throttle.blocked('a')).toBe(true);
  expect(throttle.blocked('b')).toBe(false);
  now = 1000;
  expect(throttle.blocked('a')).toBe(false);
});

it('forgets failures after a success', () => {
  const throttle = new LoginThrottle({ max: 1, windowMs: 1000, now: () => 0 });
  throttle.fail('a');
  throttle.clear('a');
  expect(throttle.blocked('a')).toBe(false);
});

it('does not keep expired emails in memory', () => {
  let now = 0;
  const throttle = new LoginThrottle({ max: 1, windowMs: 1000, now: () => now });
  for (let i = 0; i < 50; i++) throttle.fail(`old-${i}`);
  now = 2000;
  throttle.fail('new');
  expect(throttle.size).toBe(1);
});
