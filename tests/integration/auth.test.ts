import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/server/src/app.ts';
import { connect, type Database } from '../../apps/server/src/db/connect.ts';
import { createUserRepository } from '../../apps/server/src/modules/users/user.repository.ts';
import { client } from '../http.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';
const HOUR = 3_600_000;

let database: Database;
let server: Server;
let api: ReturnType<typeof client>;
let now = Date.now();

beforeAll(async () => {
  database = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  const app = createApp({ db: database.db, jwtSecret: 'x'.repeat(32), now: () => now });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  api = client(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});

afterAll(async () => {
  server?.close();
  await database?.db.dropDatabase();
  await database?.close();
});

beforeEach(() => {
  now = Date.now();
});

const newFan = (extra = {}) => ({
  email: `${randomUUID()}@example.com`,
  password: 'password123',
  name: 'Asha',
  ...extra,
});
const signup = async (extra = {}) => {
  const fan = newFan(extra);
  const res = await api('POST', '/api/auth/signup', fan);
  return { fan, ...res };
};

describe('health', () => {
  it('returns ok', async () => {
    expect(await api('GET', '/api/health')).toEqual({ status: 200, body: { status: 'ok' } });
  });
});

describe('signup', () => {
  it('creates a fan and never returns the password', async () => {
    const { status, body, fan } = await signup();
    expect(status).toBe(201);
    expect(body.token).toEqual(expect.any(String));
    expect(body.user).toEqual({ id: expect.any(String) as string, email: fan.email, name: 'Asha', role: 'fan' });
  });

  it('stores an argon2id hash, not the password', async () => {
    const { fan } = await signup();
    const stored = await database.db.collection('users').findOne({ email: fan.email });
    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(stored)).not.toContain(fan.password);
  });

  it('rejects an email already used, whatever its case', async () => {
    const { fan } = await signup();
    const res = await api('POST', '/api/auth/signup', { ...fan, email: fan.email.toUpperCase() });
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: 'EMAIL_TAKEN', message: expect.any(String) as string });
  });

  it('creates one account when identical signups race', async () => {
    const fan = newFan();
    const replies = await Promise.all(Array.from({ length: 5 }, () => api('POST', '/api/auth/signup', fan)));
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  it('ignores a role sent by the client', async () => {
    const { status, body } = await signup({ role: 'admin' });
    expect(status).toBe(201);
    expect(body.user.role).toBe('fan');
  });

  it.each([
    ['a bad email', { email: 'nope' }],
    ['a short password', { password: '12345' }],
    ['a blank name', { name: '   ' }],
    ['an object instead of an email', { email: { $ne: null } }],
  ])('rejects %s', async (_label, extra) => {
    const { status, body } = await signup(extra);
    expect(status).toBe(400);
    expect(body.error.code).toBe('INVALID_INPUT');
  });
});

describe('login', () => {
  it('returns a token and the user', async () => {
    const { fan } = await signup();
    const res = await api('POST', '/api/auth/login', { email: fan.email, password: fan.password });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.email).toBe(fan.email);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const { fan } = await signup();
    const wrong = await api('POST', '/api/auth/login', { email: fan.email, password: 'not-it-at-all' });
    const unknown = await api('POST', '/api/auth/login', { email: newFan().email, password: 'not-it-at-all' });
    expect(wrong.status).toBe(401);
    expect(unknown).toEqual(wrong);
  });

  it('blocks an email after 10 failures, then lets it back in', async () => {
    const { fan } = await signup();
    const login = (password: string) => api('POST', '/api/auth/login', { email: fan.email, password });
    for (let i = 0; i < 10; i++) expect((await login('wrong-password')).status).toBe(401);
    expect((await login(fan.password)).status).toBe(429);
    now += 5 * 60_000 + 1;
    expect((await login(fan.password)).status).toBe(200);
  });
});

describe('simulate', () => {
  const path = '/api/matches/demo/simulate';
  const adminLogin = { email: 'admin@example.com', password: 'admin-password' };
  const adminToken = async () => {
    await createUserRepository(database.db).upsertAdmin({ ...adminLogin, name: 'Admin' });
    return (await api('POST', '/api/auth/login', adminLogin)).body.token;
  };

  it('needs a valid token', async () => {
    expect((await api('POST', path, {})).status).toBe(401);
    expect((await api('POST', path, {}, 'rubbish')).status).toBe(401);
  });

  it('refuses a fan', async () => {
    const { body } = await signup();
    const res = await api('POST', path, {}, body.token);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ADMIN_ONLY');
  });

  it('refuses a token older than 24 hours', async () => {
    const token = await adminToken();
    now += 24 * HOUR + 1000;
    expect((await api('POST', path, {}, token)).status).toBe(401);
  });

  it('tells an admin the demo is already running, with or without a body', async () => {
    const token = await adminToken();
    const expected = { matchId: 'demo', status: 'already running' };
    expect(await api('POST', path, { action: 'start' }, token)).toEqual({ status: 200, body: expected });
    expect(await api('POST', path, undefined, token)).toEqual({ status: 200, body: expected });
  });

  it('gives an admin 404 for any other match', async () => {
    expect((await api('POST', '/api/matches/other/simulate', {}, await adminToken())).status).toBe(404);
  });

  it('checks the role in the database, not in the token', async () => {
    const token = await adminToken();
    await database.db.collection('users').updateOne({ email: adminLogin.email }, { $set: { role: 'fan' } });
    expect((await api('POST', path, {}, token)).status).toBe(403);
  });

  it('can be seeded twice, and the second password wins', async () => {
    await adminToken();
    await createUserRepository(database.db).upsertAdmin({ ...adminLogin, password: 'second-password', name: 'Admin' });
    expect((await api('POST', '/api/auth/login', adminLogin)).status).toBe(401);
    expect((await api('POST', '/api/auth/login', { ...adminLogin, password: 'second-password' })).status).toBe(200);
  });
});

describe('errors', () => {
  it.each([
    ['malformed JSON', '{oops', 400, 'INVALID_INPUT'],
    ['a body over the limit', { email: 'a'.repeat(20_000) }, 413, 'BODY_TOO_LARGE'],
  ])('handles %s', async (_label, body, status, code) => {
    const res = await api('POST', '/api/auth/login', body);
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
  });

  it('returns JSON for an unknown route', async () => {
    const res = await api('GET', '/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
