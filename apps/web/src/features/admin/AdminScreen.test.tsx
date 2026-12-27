import type { AdminChatMessage, AdminOverview } from '@krikbuzz/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App.tsx';
import { renderWithProviders, signedIn, urlOf } from '../../test/render.tsx';
import { AdminScreen } from './AdminScreen.tsx';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const now = '2026-12-26T10:00:10.000Z';
const overview = (extra: Partial<AdminOverview> = {}): AdminOverview => ({
  serverTime: now,
  match: {
    id: 'demo',
    loop: 21,
    lastSeq: 1240,
    innings: 2,
    score: { runs: 88, wickets: 3, legalBalls: 62, overs: '10.2', runRate: 8.52, target: 160 },
    complete: false,
    lastBallAt: '2026-12-26T10:00:08.000Z',
  },
  ai: {
    provider: 'deepseek',
    model: 'deepseek-flash',
    ask: { used: 12, cap: 20_000 },
    moderation: { used: 30, cap: 20_000 },
    ballsToday: 400,
    liveLinesToday: 380,
  },
  chat: { posted: 2, awaitingRecheck: 1, removed: 0 },
  users: { fans: 42, admins: 1 },
  ...extra,
});
const message = (id: string, text: string, extra: Partial<AdminChatMessage> = {}): AdminChatMessage => ({
  id,
  matchId: 'demo',
  userId: 'u9',
  name: 'Ravi',
  text,
  createdAt: now,
  status: 'visible',
  awaitingRecheck: false,
  ...extra,
});

function api(handlers: { overview?: () => Response; chat?: AdminChatMessage[]; retract?: () => Response } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const path = urlOf(input);
    if (path === '/api/admin/overview?match=demo') return Promise.resolve(handlers.overview?.() ?? json(overview()));
    if (path === '/api/admin/matches/demo/chat') return Promise.resolve(json({ messages: handlers.chat ?? [] }));
    if (path.endsWith('/retract') && init?.method === 'POST') return Promise.resolve(handlers.retract?.() ?? json({ id: 'm1', removed: true }));
    if (path === '/api/matches/demo/simulate') return Promise.resolve(json({ matchId: 'demo', status: 'already running' }));
    // The match screen's own calls, after navigating back.
    if (path.includes('/chat')) return Promise.resolve(json({ messages: [] }));
    if (path.includes('/leaderboard')) return Promise.resolve(json({ loop: 21, leaderboard: [], me: null }));
    return Promise.resolve(json({ matches: [] }));
  });
}

const signedInAdmin = () => signedIn('Admin', 'a1', 'admin');

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  vi.stubGlobal('WebSocket', class {
    onopen = null;
    onmessage = null;
    onclose = null;
    close() {}
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('navigation', () => {
  it('shows an admin the way to the admin page, and back, without reloading', async () => {
    signedInAdmin();
    api();
    renderWithProviders(<App />);
    await userEvent.click(screen.getByRole('link', { name: 'Admin page' }));
    expect(location.pathname).toBe('/admin');
    expect(await screen.findByRole('heading', { name: 'Match' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Back to the matches' }));
    expect(location.pathname).toBe('/');
    expect(screen.getByRole('link', { name: 'Admin page' })).toBeInTheDocument();
  });

  it('opens the admin page straight from its address, and follows the back button', async () => {
    signedInAdmin();
    api();
    history.replaceState(null, '', '/admin');
    renderWithProviders(<App />);
    expect(await screen.findByRole('heading', { name: 'Match' })).toBeInTheDocument();
    history.pushState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Match' })).toBeNull());
  });

  it('gives a fan no admin link', () => {
    signedIn();
    api();
    renderWithProviders(<App />);
    expect(screen.queryByRole('link', { name: 'Admin page' })).toBeNull();
  });
});

describe('AdminScreen', () => {
  it('asks a visitor to log in with the admin account', () => {
    api();
    renderWithProviders(<AdminScreen />);
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.getByText(/admin account/)).toBeInTheDocument();
  });

  it('tells a fan the page is for admins, and asks the server nothing', () => {
    signedIn();
    const fetch = api();
    renderWithProviders(<AdminScreen />);
    expect(screen.getByText(/This page is for admins/)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the match, AI use and accounts', async () => {
    signedInAdmin();
    api();
    renderWithProviders(<AdminScreen />);
    expect(await screen.findByText('Live: last ball 2 s ago.')).toBeInTheDocument();
    expect(screen.getByText('88/3')).toBeInTheDocument();
    expect(screen.getByText('10.2')).toBeInTheDocument();
    expect(screen.getByText('deepseek')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Ask calls used today' })).toHaveAttribute('aria-valuenow', '12');
    expect(screen.getByText(/Live AI commentary on 380 of 400 balls/)).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
  });

  it('warns when no ball has come for a while', async () => {
    signedInAdmin();
    api({ overview: () => json(overview({ match: { ...overview().match!, lastBallAt: '2026-12-26T09:59:30.000Z' } })) });
    renderWithProviders(<AdminScreen />);
    expect(await screen.findByText('No ball for 40 s: check the worker.')).toBeInTheDocument();
  });

  it('says when the server has no AI key', async () => {
    signedInAdmin();
    api({ overview: () => json(overview({ ai: { ...overview().ai, provider: null, model: null } })) });
    renderWithProviders(<AdminScreen />);
    expect(await screen.findByText(/No AI key on the server/)).toBeInTheDocument();
  });

  it('runs simulate and shows the reply', async () => {
    signedInAdmin();
    api();
    renderWithProviders(<AdminScreen />);
    await userEvent.click(await screen.findByRole('button', { name: 'Simulate the match' }));
    expect(await screen.findByText('The server says: already running.')).toBeInTheDocument();
  });

  it('lists messages with their state, and removes one after a confirm', async () => {
    signedInAdmin();
    const fetch = api({
      chat: [message('m1', 'Spam spam'), message('m2', 'Already gone', { status: 'retracted' }), message('m3', 'Hmm', { awaitingRecheck: true })],
    });
    renderWithProviders(<AdminScreen />);
    const list = within(await screen.findByRole('list', { name: 'Recent messages, newest first' }));
    expect(list.getByText('Removed')).toBeInTheDocument();
    expect(list.getByText('Awaiting AI recheck')).toBeInTheDocument();
    // A removed message has no remove button.
    expect(list.getAllByRole('button', { name: /^Remove the message/ })).toHaveLength(2);

    await userEvent.click(list.getByRole('button', { name: 'Remove the message from Ravi: Spam spam' }));
    await userEvent.click(list.getByRole('button', { name: 'Keep' }));
    expect(fetch.mock.calls.some(([u]) => urlOf(u).endsWith('/retract'))).toBe(false);

    await userEvent.click(list.getByRole('button', { name: 'Remove the message from Ravi: Spam spam' }));
    await userEvent.click(list.getByRole('button', { name: 'Remove for everyone' }));
    await waitFor(() => expect(fetch.mock.calls.some(([u]) => urlOf(u) === '/api/admin/chat/m1/retract')).toBe(true));
  });

  it('shows an error with a retry when the page does not load', async () => {
    signedInAdmin();
    api({ overview: () => json({ error: { code: 'INTERNAL', message: 'x' } }, 500) });
    renderWithProviders(<AdminScreen />);
    expect(await screen.findByText('The admin page did not load.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
