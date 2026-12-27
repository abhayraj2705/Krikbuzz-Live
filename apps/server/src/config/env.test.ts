import { expect, it } from 'vitest';
import { loadConfig } from './env.ts';

const valid = { MONGO_URL: 'mongodb://localhost', JWT_SECRET: 's'.repeat(32) };

it('fills in defaults', () => {
  expect(loadConfig(valid)).toEqual({
    port: 3000,
    mongoUrl: 'mongodb://localhost',
    mongoDb: 'krikbuzz',
    jwtSecret: valid.JWT_SECRET,
    redisUrl: null,
    predictionWindow: 'any',
    llm: null,
    askDailyCap: 20_000,
    moderationDailyCap: 20_000,
    corsOrigins: [],
    vapidPublicKey: null,
  });
});

it('reads the VAPID public key that wicket alerts subscribe with', () => {
  const key = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  expect(loadConfig({ ...valid, VAPID_PUBLIC_KEY: key }).vapidPublicKey).toBe(key);
  expect(() => loadConfig({ ...valid, VAPID_PUBLIC_KEY: 'not-a-key' })).toThrow(/VAPID_PUBLIC_KEY/);
});

it('reads the AI provider for Ask', () => {
  expect(loadConfig({ ...valid, DEEPSEEK_API_KEY: 'k' }).llm).toEqual({ provider: 'deepseek', apiKey: 'k', model: 'deepseek-flash' });
  expect(() => loadConfig({ ...valid, AI_PROVIDER: 'openrouter' })).toThrow(/OPENROUTER_API_KEY/);
});

it('reads the daily cap on Ask model calls', () => {
  expect(loadConfig({ ...valid, ASK_DAILY_CAP: '500' }).askDailyCap).toBe(500);
  expect(() => loadConfig({ ...valid, ASK_DAILY_CAP: '-1' })).toThrow(/ASK_DAILY_CAP/);
});

it('reads the daily cap on moderation calls', () => {
  expect(loadConfig({ ...valid, MODERATION_DAILY_CAP: '0' }).moderationDailyCap).toBe(0);
  expect(() => loadConfig({ ...valid, MODERATION_DAILY_CAP: 'lots' })).toThrow(/MODERATION_DAILY_CAP/);
});

it('reads the allowed web origins, and refuses anything that is not a bare origin', () => {
  expect(loadConfig({ ...valid, CORS_ORIGINS: 'https://a.vercel.app, http://localhost:5173' }).corsOrigins).toEqual([
    'https://a.vercel.app',
    'http://localhost:5173',
  ]);
  for (const bad of ['https://a.vercel.app/', 'a.vercel.app', 'https://a.vercel.app/path', '*']) {
    expect(() => loadConfig({ ...valid, CORS_ORIGINS: bad })).toThrow(/CORS_ORIGINS/);
  }
});

it('reads the prediction window', () => {
  expect(loadConfig({ ...valid, PREDICTION_WINDOW: 'next' }).predictionWindow).toBe('next');
});

it.each([
  ['a missing secret', { MONGO_URL: valid.MONGO_URL }, /JWT_SECRET/],
  ['a short secret', { ...valid, JWT_SECRET: 'short' }, /JWT_SECRET/],
  ['a missing database', { JWT_SECRET: valid.JWT_SECRET }, /MONGO_URL/],
  ['an unknown prediction window', { ...valid, PREDICTION_WINDOW: 'later' }, /PREDICTION_WINDOW/],
])('refuses to start with %s', (_label, env, message) => {
  expect(() => loadConfig(env)).toThrow(message);
});

it('starts with every optional setting passed as empty text, as Docker Compose does for one left out', () => {
  const empty = { REDIS_URL: '', PREDICTION_WINDOW: '', ASK_DAILY_CAP: '', CORS_ORIGINS: '', VAPID_PUBLIC_KEY: '', AI_PROVIDER: '' };
  expect(loadConfig({ ...valid, ...empty })).toEqual(loadConfig(valid));
  expect(() => loadConfig({ ...valid, JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
});
