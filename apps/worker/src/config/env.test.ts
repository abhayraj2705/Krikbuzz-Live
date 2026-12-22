import { expect, it } from 'vitest';
import { loadConfig } from './env.ts';

it('fills in defaults', () => {
  expect(loadConfig({ MONGO_URL: 'mongodb://localhost' })).toEqual({
    mongoUrl: 'mongodb://localhost',
    mongoDb: 'krikbuzz',
    tickMs: 2500,
    redisUrl: null,
    llm: null,
    liveDailyCap: 40_000,
  });
});

it('turns on live commentary when an AI key is set', () => {
  expect(loadConfig({ MONGO_URL: 'x', OPENROUTER_API_KEY: 'k' }).llm).toMatchObject({ provider: 'openrouter' });
});

it('COMMENTARY_MODE=bank keeps the AI off even with a key', () => {
  expect(loadConfig({ MONGO_URL: 'x', DEEPSEEK_API_KEY: 'k', COMMENTARY_MODE: 'bank' }).llm).toBeNull();
});

it.each([
  ['a missing database', {}, /MONGO_URL/],
  ['a tick over 3 s, which breaks the brief', { MONGO_URL: 'x', TICK_MS: '3500' }, /TICK_MS/],
  ['a tick that is not a number', { MONGO_URL: 'x', TICK_MS: 'fast' }, /TICK_MS/],
  ['an unknown commentary mode', { MONGO_URL: 'x', COMMENTARY_MODE: 'loud' }, /COMMENTARY_MODE/],
  ['a provider with no key', { MONGO_URL: 'x', AI_PROVIDER: 'deepseek' }, /DEEPSEEK_API_KEY/],
])('refuses to start with %s', (_label, env, message) => {
  expect(() => loadConfig(env)).toThrow(message);
});
