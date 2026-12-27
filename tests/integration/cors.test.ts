import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../apps/server/src/app.ts';
import { connect, type Database } from '../../apps/server/src/db/connect.ts';

const MONGO_URL = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27018/?directConnection=true';
const APP = 'https://web.example.vercel.app';

let database: Database;
let server: Server;
let base: string;

beforeAll(async () => {
  database = await connect(MONGO_URL, `test_${randomUUID().slice(0, 8)}`);
  const app = createApp({ db: database.db, jwtSecret: 'x'.repeat(32), now: Date.now, corsOrigins: [APP] });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server?.close();
  await database?.db.dropDatabase();
  await database?.close();
});

it('answers the preflight for an allowed origin, with the token and JSON headers', async () => {
  const res = await fetch(`${base}/api/matches/demo/chat`, {
    method: 'OPTIONS',
    headers: { origin: APP, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type' },
  });
  expect(res.status).toBe(204);
  expect(res.headers.get('access-control-allow-origin')).toBe(APP);
  expect(res.headers.get('access-control-allow-methods')).toContain('POST');
  expect(res.headers.get('access-control-allow-methods')).toContain('DELETE'); // turning wicket alerts off
  expect(res.headers.get('access-control-allow-headers')).toBe('authorization, content-type');
  expect(res.headers.get('access-control-allow-credentials')).toBeNull();
});

it('marks replies to an allowed origin, errors included', async () => {
  const ok = await fetch(`${base}/api/health`, { headers: { origin: APP } });
  expect(ok.headers.get('access-control-allow-origin')).toBe(APP);
  expect(ok.headers.get('vary')).toContain('Origin');
  const missing = await fetch(`${base}/api/matches/nope/chat`, { headers: { origin: APP } });
  expect(missing.status).toBe(404);
  expect(missing.headers.get('access-control-allow-origin')).toBe(APP);
});

it('gives any other origin no CORS headers', async () => {
  const res = await fetch(`${base}/api/health`, { headers: { origin: 'https://evil.example' } });
  expect(res.status).toBe(200);
  expect(res.headers.get('access-control-allow-origin')).toBeNull();
  const preflight = await fetch(`${base}/api/health`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
  expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
});
