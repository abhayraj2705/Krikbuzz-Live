import type { MatchListItem, PredictionView } from '@krikbuzz/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, signedIn, urlOf } from '../../test/render.tsx';
import { PredictPanel } from './PredictPanel.tsx';

const match: MatchListItem = {
  id: 'demo',
  name: 'MUM vs CHE',
  status: 'live',
  teams: [],
  lastSeq: 100,
  loop: 3,
  innings: 1,
  battingTeamId: 'mum',
  score: { runs: 50, wickets: 2, legalBalls: 38, overs: '6.2', runRate: 7.9, target: null },
  nextOver: { loop: 3, innings: 1, over: 8 },
  complete: false,
  result: null,
};

const view = (facts: Partial<PredictionView>): PredictionView => ({
  matchId: 'demo',
  loop: 3,
  innings: 1,
  over: 8,
  bucket: '6-10',
  status: 'accepted',
  points: null,
  ...facts,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Answers each API path; anything else fails the test. */
function api(routes: Record<string, (init?: RequestInit) => Response>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const path = urlOf(input);
    const route = routes[`${init?.method ?? 'GET'} ${path}`];
    if (!route) throw new Error(`Unexpected ${init?.method ?? 'GET'} ${path}`);
    return Promise.resolve(route(init));
  });
}

const renderPanel = () => renderWithProviders(<PredictPanel matchId="demo" match={match} latest={null} />);

beforeEach(() => localStorage.clear());

describe('PredictPanel', () => {
  it('asks a visitor to log in first, and says how scoring works', () => {
    renderPanel();
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.getByText(/10 points for the right range, 3 for the one next to it/i)).toBeInTheDocument();
  });

  it('offers the next over with three one-tap choices and when it closes', async () => {
    signedIn();
    api({ 'GET /api/matches/demo/predictions/me': () => json({ predictions: [] }) });
    renderPanel();
    expect(screen.getByRole('heading', { name: /predict over 8/i })).toBeInTheDocument();
    expect(screen.getByText(/balls 7\.1 to 7\.6/i)).toBeInTheDocument();
    expect(screen.getByText(/closes in 4 balls/i)).toBeInTheDocument();
    const group = screen.getByRole('group', { name: /runs in over 8/i });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['0-5runs', '6-10runs', '11+runs']);
    await screen.findByText(/no picks yet/i);
  });

  it('sends the pick in one tap and shows it locked in', async () => {
    signedIn();
    let mine: PredictionView[] = [];
    const fetch = api({
      'GET /api/matches/demo/predictions/me': () => json({ predictions: mine }),
      'POST /api/matches/demo/predictions': () => {
        mine = [view({ bucket: '11+' })];
        return json({ prediction: mine[0] }, 201);
      },
      'GET /api/matches/demo/leaderboard': () => json({ loop: 3, leaderboard: [], me: null }),
    });
    renderPanel();
    await userEvent.click(await screen.findByRole('button', { name: /11\+/ }));

    expect(await screen.findByText(/you picked 11\+ for over 8/i)).toBeInTheDocument();
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ loop: 3, innings: 1, over: 8, bucket: '11+' });
    expect(new Headers(post[1]!.headers).get('authorization')).toBe('Bearer token-u1');
    expect(screen.getByRole('button', { name: /11\+/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /0-5/ })).toBeDisabled();
  });

  it('after the match ends, predicts the next match\'s first over by its loop', async () => {
    signedIn();
    const fetch = api({
      'GET /api/matches/demo/predictions/me': () => json({ predictions: [] }),
      'POST /api/matches/demo/predictions': () => json({ prediction: view({ loop: 4, over: 1 }) }, 201),
      'GET /api/matches/demo/leaderboard': () => json({ loop: 3, leaderboard: [], me: null }),
    });
    const finished = { ...match, complete: true, nextOver: { loop: 4, innings: 1, over: 1 } };
    renderWithProviders(<PredictPanel matchId="demo" match={finished} latest={null} />);
    expect(screen.getByText(/first over of the next match/i)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /0-5/ }));
    await waitFor(() => expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true));
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ loop: 4, innings: 1, over: 1, bucket: '0-5' });
  });

  it('shows the pick already made for this over', async () => {
    signedIn();
    api({ 'GET /api/matches/demo/predictions/me': () => json({ predictions: [view({ bucket: '0-5' })] }) });
    renderPanel();
    expect(await screen.findByText(/you picked 0-5 for over 8/i)).toBeInTheDocument();
  });

  it('explains a pick that came too late', async () => {
    signedIn();
    api({
      'GET /api/matches/demo/predictions/me': () => json({ predictions: [] }),
      'POST /api/matches/demo/predictions': () =>
        json({ error: { code: 'OVER_LOCKED', message: 'Predictions for this over are closed.' } }, 409),
      'GET /api/matches/demo/leaderboard': () => json({ loop: 3, leaderboard: [], me: null }),
    });
    renderPanel();
    await userEvent.click(await screen.findByRole('button', { name: /6-10/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/over 8 has started/i);
  });

  it('lists recent picks with the points they won', async () => {
    signedIn();
    api({
      'GET /api/matches/demo/predictions/me': () =>
        json({
          predictions: [
            view({ over: 7, status: 'accepted' }),
            view({ over: 6, status: 'scored', points: 10 }),
            view({ over: 5, status: 'scored', points: 0 }),
            view({ over: 4, status: 'void', points: null }),
          ],
        }),
    });
    renderPanel();
    const list = await screen.findByRole('list', { name: /your picks/i });
    const rows = within(list).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual([
      expect.stringMatching(/over 7.*6-10.*waiting/i),
      expect.stringMatching(/over 6.*6-10.*\+10/i),
      expect.stringMatching(/over 5.*6-10.*0 points/i),
      expect.stringMatching(/over 4.*6-10.*not bowled/i),
    ]);
  });

  it('signs out when the token has expired', async () => {
    signedIn();
    api({
      'GET /api/matches/demo/predictions/me': () =>
        json({ error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } }, 401),
    });
    renderPanel();
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  });
});
