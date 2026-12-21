// Phase 1 exit test. Runs against any deployment: set TARGET_URL, ADMIN_EMAIL and ADMIN_PASSWORD.
import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { client } from '../http.ts';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} to run the contract tests`);
  return value;
}

const api = client(required('TARGET_URL').replace(/\/$/, ''));
const fan = { email: `fan-${randomUUID()}@example.com`, password: 'password123', name: 'Test Fan' };
let fanToken: string;

beforeAll(async () => {
  const res = await api('POST', '/api/auth/signup', fan);
  expect(res.status).toBe(201);
  expect(res.body.user).toMatchObject({ email: fan.email, name: fan.name, role: 'fan' });
  fanToken = res.body.token;
});

it('reports health', async () => {
  expect(await api('GET', '/api/health')).toEqual({ status: 200, body: { status: 'ok' } });
});

it('rejects a second signup with the same email', async () => {
  expect((await api('POST', '/api/auth/signup', fan)).status).toBe(409);
});

it('logs in with the right password only', async () => {
  const ok = await api('POST', '/api/auth/login', { email: fan.email, password: fan.password });
  expect(ok.status).toBe(200);
  expect(ok.body.token).toEqual(expect.any(String));
  const bad = await api('POST', '/api/auth/login', { email: fan.email, password: 'wrong-password' });
  expect(bad.status).toBe(401);
});

it('lets only an admin simulate', async () => {
  const path = '/api/matches/demo/simulate';
  expect((await api('POST', path, {})).status).toBe(401);
  expect((await api('POST', path, {}, fanToken)).status).toBe(403);

  const admin = await api('POST', '/api/auth/login', {
    email: required('ADMIN_EMAIL'),
    password: required('ADMIN_PASSWORD'),
  });
  expect(admin.status).toBe(200);
  expect((await api('POST', path, {}, admin.body.token)).status).toBe(200);
});
