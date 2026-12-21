import { expect, it } from 'vitest';
import { loadConfig } from './env.ts';

it('fills in defaults', () => {
  expect(loadConfig({ MONGO_URL: 'mongodb://localhost' })).toEqual({
    mongoUrl: 'mongodb://localhost',
    mongoDb: 'krikbuzz',
    tickMs: 2500,
    redisUrl: null,
  });
});

it.each([
  ['a missing database', {}, /MONGO_URL/],
  ['a tick over 3 s, which breaks the brief', { MONGO_URL: 'x', TICK_MS: '3500' }, /TICK_MS/],
  ['a tick that is not a number', { MONGO_URL: 'x', TICK_MS: 'fast' }, /TICK_MS/],
])('refuses to start with %s', (_label, env, message) => {
  expect(() => loadConfig(env)).toThrow(message);
});
