import type { LeaderboardEntry, LeaderboardReply } from '@krikbuzz/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, signedIn } from '../../test/render.tsx';
import { Leaderboard } from './Leaderboard.tsx';

const entry = (rank: number, name: string, points: number, userId = name): LeaderboardEntry => ({
  rank,
  userId,
  name,
  points,
  exact: Math.floor(points / 10),
});

const reply = (body: LeaderboardReply | object, status = 200) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeEach(() => localStorage.clear());

describe('Leaderboard', () => {
  it('shows a skeleton while loading', () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}));
    renderWithProviders(<Leaderboard matchId="demo" currentLoop={3} />);
    expect(screen.getByRole('status', { name: /loading the leaderboard/i })).toBeInTheDocument();
  });

  it('lists fans by rank with their points', async () => {
    reply({ loop: 3, leaderboard: [entry(1, 'Bea', 23), entry(1, 'Dev', 23), entry(3, 'Cal', 0)], me: null });
    renderWithProviders(<Leaderboard matchId="demo" currentLoop={3} />);
    const rows = await screen.findAllByRole('row');
    expect(rows.slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['1', 'Bea', '23'],
      ['1', 'Dev', '23'],
      ['3', 'Cal', '0'],
    ]);
  });

  it('marks my row', async () => {
    signedIn('Dev', 'u-dev');
    const me = entry(2, 'Dev', 13, 'u-dev');
    reply({ loop: 3, leaderboard: [entry(1, 'Bea', 23), me], me });
    renderWithProviders(<Leaderboard matchId="demo" currentLoop={3} />);
    const row = await screen.findByRole('row', { name: /dev/i });
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(row).toHaveTextContent('(you)');
  });

  it('adds my row below the top fans when I am further down', async () => {
    signedIn('Zed', 'u-zed');
    const me = entry(87, 'Zed', 3, 'u-zed');
    reply({ loop: 3, leaderboard: [entry(1, 'Bea', 23)], me });
    renderWithProviders(<Leaderboard matchId="demo" currentLoop={3} />);
    expect(await screen.findByRole('row', { name: /zed/i })).toHaveTextContent('87');
  });

  it('says when it is still showing the last match', async () => {
    reply({ loop: 2, leaderboard: [entry(1, 'Bea', 23)], me: null });
    renderWithProviders(<Leaderboard matchId="demo" currentLoop={3} />);
    expect(await screen.findByText(/last match/i)).toBeInTheDocument();
  });

  it('explains how to get on an empty board', async () => {
    reply({ loop: 3, leaderboard: [], me: null });
    renderWithProviders(<Leaderboard matchId="demo" currentLoop={3} />);
    expect(await screen.findByText(/predict the next over to get on the board/i)).toBeInTheDocument();
  });

  it('offers a retry when loading fails', async () => {
    const fetch = reply({ error: { code: 'INTERNAL', message: 'Something went wrong.' } }, 500);
    renderWithProviders(<Leaderboard matchId="demo" currentLoop={3} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load the leaderboard/i);
    fetch.mockResolvedValue(new Response(JSON.stringify({ loop: 3, leaderboard: [entry(1, 'Bea', 23)], me: null })));
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('row', { name: /bea/i })).toBeInTheDocument();
  });
});
