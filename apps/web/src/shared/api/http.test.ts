import { describe, expect, it, vi } from 'vitest';
import { ApiError, getJson, sendJson } from './http.ts';

const reply = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('getJson', () => {
  it('returns the parsed body', async () => {
    reply(200, { status: 'ok' });
    await expect(getJson('/api/health')).resolves.toEqual({ status: 'ok' });
  });

  it('gives nothing for 204 No Content, as DELETE answers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    await expect(sendJson('DELETE', '/api/matches/demo/push', { endpoint: 'x' }, 't')).resolves.toBeUndefined();
  });

  it('turns the API error shape into an ApiError', async () => {
    reply(404, { error: { code: 'MATCH_NOT_FOUND', message: 'There is no such match.' } });
    const error = await getJson('/api/matches/x/scorecard').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: 'MATCH_NOT_FOUND', message: 'There is no such match.' });
  });

  it('still gives a readable error when the body is not JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    await expect(getJson('/api/matches')).rejects.toMatchObject({ status: 502, code: 'HTTP_502' });
  });

  it('reports a network failure as status 0', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(getJson('/api/matches')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });
});

describe('sendJson', () => {
  it('sends the body as JSON with the token, and returns the reply', async () => {
    const fetch = reply(201, { ok: true });
    await expect(sendJson('POST', '/api/x', { a: 1 }, 'tok')).resolves.toEqual({ ok: true });
    const [path, init] = fetch.mock.calls[0]!;
    expect(path).toBe('/api/x');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"a":1}');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer tok');
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
  });

  it('turns an error reply into an ApiError', async () => {
    reply(409, { error: { code: 'OVER_LOCKED', message: 'Predictions for this over are closed.' } });
    await expect(sendJson('POST', '/api/x', {})).rejects.toMatchObject({ status: 409, code: 'OVER_LOCKED' });
  });
});
