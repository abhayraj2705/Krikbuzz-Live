import type { BallMessage, MatchListItem } from '@krikbuzz/contracts';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { renderWithProviders, urlOf } from '../../test/render.tsx';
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

const renderScreen = (refreshDelayMs?: number) => renderWithProviders(<MatchScreen matchId="demo" refreshDelayMs={refreshDelayMs} />);

const leaderboardCalls = () => fetchMock.mock.calls.filter(([url]) => urlOf(url).includes('/leaderboard')).length;

let fetchMock: MockInstance<typeof fetch>;

beforeEach(() => {
  FakeWebSocket.all = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
  localStorage.clear();
  fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const body = urlOf(url).includes('/leaderboard') ? { loop: 3, leaderboard: [], me: null } : { matches: [demo] };
    return Promise.resolve(new Response(JSON.stringify(body)));
  });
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

  it('shows the feed first on a phone, with Predict, Ask and Leaderboard one tab away', async () => {
    renderScreen();
    expect(screen.getByRole('tab', { name: 'Feed' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Feed' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Predict' }));
    expect(screen.getByRole('tab', { name: 'Predict' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Ask' }));
    expect(screen.getByRole('tabpanel', { name: 'Ask' })).toHaveTextContent(/log in/i);

    await userEvent.click(screen.getByRole('tab', { name: 'Leaderboard' }));
    expect(await screen.findByText(/predict the next over to get on the board/i)).toBeInTheDocument();
  });

  it('refreshes the leaderboard shortly after an over ends, even as the next ball arrives', async () => {
    renderScreen(50);
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    await waitFor(() => expect(leaderboardCalls()).toBe(1));
    server.open();
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'reset', reason: 'ahead', head: 120 }) }));
    server.send(ball(121, { overComplete: true }));
    server.send(ball(122)); // must not cancel the refresh
    await waitFor(() => expect(leaderboardCalls()).toBe(2));
  });
});
