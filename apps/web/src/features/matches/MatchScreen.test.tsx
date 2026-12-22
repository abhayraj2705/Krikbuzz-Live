import type { BallMessage, MatchListItem } from '@krikbuzz/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBall } from '../feed/test-balls.ts';
import { MatchScreen, OPENING_BALLS } from './MatchScreen.tsx';

/** Stands in for the browser WebSocket. Each instance is kept so the test can play the server. */
class FakeWebSocket {
  static all: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  closed = false;

  constructor(readonly url: string) {
    FakeWebSocket.all.push(this);
  }

  close() {
    this.closed = true;
  }
}

const server = {
  get socket() {
    return FakeWebSocket.all.at(-1)!;
  },
  open() {
    act(() => this.socket.onopen?.());
  },
  send(ball: BallMessage) {
    act(() => this.socket.onmessage?.({ data: JSON.stringify(ball) }));
  },
  drop() {
    act(() => this.socket.onclose?.({ code: 1006 }));
  },
};

const demo: MatchListItem = {
  id: 'demo',
  name: 'Mumbai Monsoons vs Chennai Comets',
  status: 'live',
  teams: [
    { id: 'mum', name: 'Mumbai Monsoons', shortName: 'MUM' },
    { id: 'che', name: 'Chennai Comets', shortName: 'CHE' },
  ],
  lastSeq: 120,
  loop: 3,
  innings: 1,
  battingTeamId: 'mum',
  score: { runs: 100, wickets: 2, legalBalls: 90, overs: '15.0', runRate: 6.67, target: null },
  nextOver: { loop: 3, innings: 1, over: 17 },
  complete: false,
  result: null,
};

const ball = (seq: number, facts: Partial<BallMessage> = {}) =>
  makeBall({
    seq,
    loop: 3,
    innings: 1,
    over: 16,
    overText: `15.${seq - 120}`,
    commentary: `Ball ${seq}`,
    score: { runs: 100 + seq - 120, wickets: 2, legalBalls: 90 + seq - 120, overs: `15.${seq - 120}`, runRate: 6.7, target: null },
    ...facts,
  });

function renderScreen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MatchScreen matchId="demo" />
    </QueryClientProvider>,
  );
}

let fetchMock: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  FakeWebSocket.all = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
  fetchMock = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ matches: [demo] }))));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MatchScreen', () => {
  it(`opens the feed ${OPENING_BALLS} balls back from the match reply`, async () => {
    renderScreen();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    const url = new URL(server.socket.url);
    expect(url.pathname).toBe('/ws');
    expect(url.searchParams.get('matchId')).toBe('demo');
    expect(url.searchParams.get('since')).toBe(String(120 - OPENING_BALLS));
  });

  it('updates the scoreboard and the feed from live balls', async () => {
    renderScreen();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    server.open();
    // The replay starts at since + 1; the test skips straight to the newest balls by moving the cursor.
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'reset', reason: 'ahead', head: 120 }) }));
    server.send(ball(121, { batRuns: 4, runs: 4 }));
    server.send(ball(122));

    expect(await screen.findByText('102/2')).toBeInTheDocument();
    expect(screen.getByText('Ball 121')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: /this over/i })).toHaveTextContent('40');
  });

  it('shows a reconnecting banner but keeps the last score when the socket drops', async () => {
    renderScreen();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    server.open();
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'reset', reason: 'ahead', head: 120 }) }));
    server.send(ball(121));
    server.drop();

    expect(screen.getByText(/reconnecting/i)).toBeInTheDocument();
    expect(screen.getByText('101/2')).toBeInTheDocument();
  });

  it('fetches the match again when an innings ends, to learn the new batting side', async () => {
    renderScreen();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    const fetchesBefore = fetchMock.mock.calls.length;
    server.open();
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'reset', reason: 'ahead', head: 120 }) }));
    server.send(ball(121, { inningsComplete: true, overComplete: true }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(fetchesBefore));
  });
});
