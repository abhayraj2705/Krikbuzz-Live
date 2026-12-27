import type { MatchListItem } from '@krikbuzz/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App.tsx';
import { renderWithProviders, urlOf } from '../../test/render.tsx';
import { MatchesScreen } from './MatchesScreen.tsx';
import { makeScorecard } from './test-scorecard.ts';

const match = (id: string, a: [string, string], b: [string, string], facts: Partial<MatchListItem> = {}): MatchListItem => ({
  id,
  name: `${a[1]} vs ${b[1]}`,
  status: 'live',
  teams: [
    { id: a[0], name: a[1], shortName: a[0].toUpperCase() },
    { id: b[0], name: b[1], shortName: b[0].toUpperCase() },
  ],
  lastSeq: 120,
  loop: 3,
  innings: 1,
  battingTeamId: a[0],
  score: { runs: 40, wickets: 1, legalBalls: 30, overs: '5.0', runRate: 8, target: null },
  nextOver: { loop: 3, innings: 1, over: 7 },
  complete: false,
  result: null,
  ...facts,
});
const matches = [
  match('demo', ['mum', 'Mumbai Monsoons'], ['che', 'Chennai Comets']),
  match('kol-del', ['kol', 'Kolkata Kites'], ['del', 'Delhi Drifters'], {
    innings: 2,
    battingTeamId: 'del',
    score: { runs: 145, wickets: 3, legalBalls: 99, overs: '16.3', runRate: 8.79, target: 167 },
  }),
];

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  vi.stubGlobal('WebSocket', class {
    onopen = null;
    onmessage = null;
    onclose = null;
    close() {}
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const path = urlOf(input);
    const body = path.includes('/leaderboard')
      ? { loop: 3, leaderboard: [], me: null }
      : path.includes('/scorecard')
        ? makeScorecard()
        : path.includes('/chat')
          ? { messages: [] }
          : path.includes('/summaries')
            ? { summaries: [] }
            : { matches };
    return Promise.resolve(new Response(JSON.stringify(body)));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('the list of matches', () => {
  it('shows every live match with both scores and the state of play', async () => {
    renderWithProviders(<MatchesScreen />);
    const [first, second] = await screen.findAllByRole('listitem');
    expect(first).toHaveTextContent('Mumbai Monsoons40/1(5.0)');
    expect(first).toHaveTextContent('Chennai CometsYet to bat');
    expect(second).toHaveTextContent('Kolkata Kites166');
    expect(second).toHaveTextContent('Delhi Drifters145/3(16.3)');
    expect(second).toHaveTextContent('DEL need 22 runs from 21 balls');
  });

  it('says when no match is on, and offers a retry when loading fails', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(new Response('{}', { status: 500 })));
    renderWithProviders(<MatchesScreen />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load the matches/i);
    fetch.mockImplementation(() => Promise.resolve(new Response('{"matches":[]}')));
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText(/No match is on just now/)).toBeInTheDocument();
  });

  it('opens a match, switches to another and goes back to the list', async () => {
    renderWithProviders(<App />);
    await userEvent.click(await screen.findByRole('link', { name: /Kolkata Kites/ }));
    expect(location.pathname).toBe('/match/kol-del');
    const nav = within(await screen.findByRole('navigation', { name: 'Live matches' }));
    expect(nav.getByRole('link', { name: /DEL/ })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(nav.getByRole('link', { name: /MUM/ }));
    expect(location.pathname).toBe('/match/demo');
    expect(await screen.findByRole('heading', { name: 'Mumbai Monsoons vs Chennai Comets' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'All' }));
    expect(screen.getByRole('heading', { name: 'Live matches' })).toBeInTheDocument();
  });
});
