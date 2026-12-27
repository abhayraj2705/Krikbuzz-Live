import type { BallMessage, LeaderboardEntry, MatchListItem } from '@krikbuzz/contracts';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { save } from '../../shared/offline/saved.ts';
import { renderWithProviders, urlOf } from '../../test/render.tsx';
import { makeBall } from '../feed/test-balls.ts';
import { MatchScreen, OPENING_BALLS } from './MatchScreen.tsx';
import { makeScorecard } from './test-scorecard.ts';
import { makeSummary } from '../summary/test-summary.ts';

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

const leaderboardCalls = () => fetchMock.mock.calls.filter(([url]) => urlOf(url).endsWith('/leaderboard')).length;

let fetchMock: MockInstance<typeof fetch>;

beforeEach(() => {
  FakeWebSocket.all = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
  localStorage.clear();
  fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const path = urlOf(url);
    const body = path.includes('/leaderboard')
      ? { loop: 3, leaderboard: [], me: null }
      : path.includes('/scorecard')
        ? makeScorecard({ current: { innings: 1, strikerId: 'p1', nonStrikerId: 'p2', bowlerId: 'q6' } })
        : path.includes('/chat')
          ? { messages: [] }
          : path.includes('/summaries')
            ? { summaries: [] }
            : { matches: [demo] };
    return Promise.resolve(new Response(JSON.stringify(body)));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const chatCalls = () => fetchMock.mock.calls.filter(([url]) => urlOf(url).includes('/chat')).length;

describe('MatchScreen', () => {
  it('shows chat from the socket, removes retracted messages, and fetches the chat again after a drop', async () => {
    renderScreen();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    server.open();
    await userEvent.click(screen.getByRole('tab', { name: 'Chat' }));
    await screen.findByText('No messages yet. Say hello to the other fans.');
    const chat = { id: 'm1', matchId: 'demo', userId: 'u9', name: 'Ravi', text: 'What a game', createdAt: new Date().toISOString() };
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'chat', message: chat }) }));
    expect(await screen.findByText('What a game')).toBeInTheDocument();
    // Another match's message on the same socket is not shown.
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'chat', message: { ...chat, id: 'm2', matchId: 'other', text: 'Elsewhere' } }) }));
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'chat_retracted', matchId: 'demo', id: 'm1' }) }));
    await waitFor(() => expect(screen.queryByText('What a game')).toBeNull());
    expect(screen.queryByText('Elsewhere')).toBeNull();

    const before = chatCalls();
    server.drop();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(1), { timeout: 3000 });
    server.open();
    await waitFor(() => expect(chatCalls()).toBe(before + 1));
  });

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

  it('celebrates a six that arrives live, but not a six in the replay on connecting', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const scene = () => document.querySelector('[data-moment]')?.getAttribute('data-moment') ?? null;
    renderScreen();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    server.open();
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'reset', reason: 'ahead', head: 120 }) }));
    // A replay burst: both balls within the same moment.
    server.send(ball(121));
    server.send(ball(122, { batRuns: 6, runs: 6 }));
    expect(await screen.findByText('Ball 122')).toBeInTheDocument();
    expect(scene()).toBeNull();

    // The next ball, bowled 2.5 s later.
    now += 2500;
    server.send(ball(123, { batRuns: 6, runs: 6, strikerName: 'V. Menon', bowlerName: 'K. Iqbal' }));
    await waitFor(() => expect(scene()).toBe('six'));
    expect(screen.getByText('V. Menon hits K. Iqbal over the rope')).toBeInTheDocument();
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

  it('opens with no network on the last scorecard it saw, saying when that was (phase 8)', async () => {
    const savedAt = Date.now() - 3_600_000; // an hour ago
    save('matches', { matches: [demo] }, savedAt);
    save('scorecard/demo', makeScorecard({ current: { innings: 1, strikerId: 'p1', nonStrikerId: 'p2', bowlerId: 'q6' } }), savedAt);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const { client } = renderScreen();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    server.drop(); // no network: the socket cannot open
    // Only once both fetches have failed: the saved copy must survive the error, not just come first.
    await waitFor(() => {
      expect(client.getQueryState(['matches'])?.status).toBe('error');
      expect(client.getQueryState(['scorecard', 'demo'])?.status).toBe('error');
    });

    const banner = await screen.findByText(/You're offline/);
    expect(banner).toHaveTextContent(`Last updated ${new Date(savedAt).toLocaleTimeString()}`);
    expect(screen.getByText('100/2')).toBeInTheDocument();
    expect(screen.getAllByText('MUM').length).toBeGreaterThan(0);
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

  // jsdom has no layout, so this checks the classes that keep the board from spilling over the panel below it.
  it('lets the scoreboard column grow for the feed only, so it never overlaps another panel on a phone', async () => {
    renderScreen();
    const column = screen.getByRole('tablist', { name: 'Match' }).parentElement!;
    expect(column).toHaveClass('flex-1');

    for (const name of ['Predict', 'Chat', 'Ask', 'Leaderboard']) {
      await userEvent.click(screen.getByRole('tab', { name }));
      expect(column).toHaveClass('flex-none');
      expect(column).not.toHaveClass('flex-1');
    }

    await userEvent.click(screen.getByRole('tab', { name: 'Feed' }));
    expect(column).toHaveClass('flex-1');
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

  it('announces the leaderboard winner after the last ball, even though the next match has begun', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const entry = (rank: number, name: string, points: number): LeaderboardEntry => ({ rank, userId: name, name, points, exact: 1 });
    const usual = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) =>
      urlOf(url).endsWith('/leaderboard?loop=3')
        ? Promise.resolve(new Response(JSON.stringify({ loop: 3, leaderboard: [entry(1, 'Asha', 43), entry(2, 'Ravi', 20)], me: null })))
        : usual(url, init),
    );
    renderScreen(50);
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    server.open();
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'reset', reason: 'ahead', head: 120 }) }));
    server.send(ball(121));
    now += 2500;
    server.send(ball(122, { innings: 2, overComplete: true, inningsComplete: true, matchComplete: true }));
    server.send(ball(123, { loop: 4, over: 1 }));

    const card = await screen.findByRole('status', { name: 'Leaderboard winner' });
    expect(card).toHaveTextContent('Asha wins!');
    expect(card).toHaveTextContent('43 pts');
    // The chat and the leaderboard keep it.
    expect(screen.getAllByText(/Asha won match 3's leaderboard with 43 points/)).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('status', { name: 'Leaderboard winner' })).toBeNull();
  });

  it('floats a cheer up the chat while it is open', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); // a phone
    renderScreen();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    server.open();
    const cheer = () => act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'cheer', matchId: 'demo', cheer: '🔥' }) }));
    cheer();
    expect(screen.queryByText('🔥')).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: 'Chat' }));
    cheer();
    expect(screen.getByText('🔥')).toBeInTheDocument();
  });

  it('shows the innings summary when it arrives, and its AI wording in its place', async () => {
    renderScreen();
    await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
    server.open();
    const summary = makeSummary();
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'summary', summary }) }));
    const card = await screen.findByRole('region', { name: 'First innings, match 3' });
    expect(card).toHaveTextContent(summary.lines[0]!);

    const worded = { ...summary, source: 'ai', lines: ['Menon lit it up: 68 off 41 balls, 4 sixes.', ...summary.lines.slice(1)] };
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'summary', summary: worded }) }));
    expect(await screen.findByText('Menon lit it up: 68 off 41 balls, 4 sixes.')).toBeInTheDocument();
    expect(screen.getAllByRole('region', { name: /innings, match/ })).toHaveLength(1);
    // Another match's summary on the same socket is not shown.
    act(() => server.socket.onmessage?.({ data: JSON.stringify({ type: 'summary', summary: { ...summary, matchId: 'other', loop: 9 } }) }));
    expect(screen.queryByRole('region', { name: 'First innings, match 9' })).toBeNull();
  });

  it('says so when there is no such match, with the way to the live ones', async () => {
    renderWithProviders(<MatchScreen matchId="nope" />);
    expect(await screen.findByRole('heading', { name: 'There is no such match' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the live matches' })).toHaveAttribute('href', '/');
  });
});
