import { expect, it } from 'vitest';
import { parseSince } from './since.ts';

it.each([
  [null, { kind: 'live' }],
  ['0', { kind: 'from', seq: 0 }],
  ['5123', { kind: 'from', seq: 5123 }],
])('reads since=%s', (raw, expected) => {
  expect(parseSince(raw)).toEqual(expected);
});

it.each(['', '-1', '1.5', '1e3', 'abc', ' 1', '99999999999999999999'])('rejects since=%j', (raw) => {
  expect(parseSince(raw)).toEqual({ kind: 'invalid' });
});
