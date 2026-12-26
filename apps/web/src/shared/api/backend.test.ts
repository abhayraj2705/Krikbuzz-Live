import { describe, expect, it } from 'vitest';
import { apiUrl, socketUrl } from './backend.ts';

describe('apiUrl', () => {
  it('stays on this origin with no base, and goes to the API host with one', () => {
    expect(apiUrl('/api/matches', '')).toBe('/api/matches');
    expect(apiUrl('/api/matches', 'https://api.example.com')).toBe('https://api.example.com/api/matches');
  });
});

describe('socketUrl', () => {
  const page = { protocol: 'https:', host: 'web.vercel.app' };
  it('uses the page host with no base, wss on https', () => {
    expect(socketUrl('/ws?matchId=demo', '', page)).toBe('wss://web.vercel.app/ws?matchId=demo');
    expect(socketUrl('/ws', '', { protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/ws');
  });

  it('uses the API host when one is set', () => {
    expect(socketUrl('/ws?matchId=demo', 'https://api.example.com', page)).toBe('wss://api.example.com/ws?matchId=demo');
    expect(socketUrl('/ws', 'http://localhost:8080', page)).toBe('ws://localhost:8080/ws');
  });
});
