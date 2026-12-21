import { describe, expect, it, vi } from 'vitest';
import { ApiError, getJson } from './http.ts';

const reply = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('getJson', () => {
  it('returns the parsed body', async () => {
    reply(200, { status: 'ok' });
    await expect(getJson('/api/health')).resolves.toEqual({ status: 'ok' });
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
