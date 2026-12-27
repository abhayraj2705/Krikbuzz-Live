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
    push: null,
  });
});

const PUBLIC = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const PRIVATE = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';

it('turns on wicket alerts with a VAPID key pair and a contact URL', () => {
  expect(
    loadConfig({ MONGO_URL: 'x', VAPID_PUBLIC_KEY: PUBLIC, VAPID_PRIVATE_KEY: PRIVATE, VAPID_SUBJECT: 'https://krikbuzz.example' }).push,
  ).toEqual({ keys: { publicKey: PUBLIC, privateKey: PRIVATE }, subject: 'https://krikbuzz.example' });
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
  ['half a VAPID key pair', { MONGO_URL: 'x', VAPID_PUBLIC_KEY: PUBLIC, VAPID_SUBJECT: 'https://a.example' }, /VAPID/],
  ['VAPID keys with no contact', { MONGO_URL: 'x', VAPID_PUBLIC_KEY: PUBLIC, VAPID_PRIVATE_KEY: PRIVATE }, /VAPID_SUBJECT/],
  ['a VAPID contact that is not mailto: or https:', { MONGO_URL: 'x', VAPID_PUBLIC_KEY: PUBLIC, VAPID_PRIVATE_KEY: PRIVATE, VAPID_SUBJECT: 'me' }, /VAPID_SUBJECT/],
  ['a malformed VAPID key', { MONGO_URL: 'x', VAPID_PUBLIC_KEY: 'abc', VAPID_PRIVATE_KEY: PRIVATE, VAPID_SUBJECT: 'https://a.example' }, /VAPID_PUBLIC_KEY/],
])('refuses to start with %s', (_label, env, message) => {
  expect(() => loadConfig(env)).toThrow(message);
});

it('starts with every optional setting passed as empty text, as Docker Compose does for one left out', () => {
  const env = { MONGO_URL: 'x' };
  expect(loadConfig({ ...env, TICK_MS: '', REDIS_URL: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '' })).toEqual(loadConfig(env));
  expect(() => loadConfig({ MONGO_URL: '' })).toThrow(/MONGO_URL/);
});
