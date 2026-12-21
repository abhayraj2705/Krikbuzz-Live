import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MatchListItem } from '@krikbuzz/contracts';
import { describe, expect, it, vi } from 'vitest';
import { Scoreboard } from './Scoreboard.tsx';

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
  innings: 2,
  battingTeamId: 'che',
  score: { runs: 112, wickets: 3, legalBalls: 88, overs: '14.4', runRate: 7.64, target: 168 },
  nextOver: { loop: 3, innings: 2, over: 16 },
  complete: false,
  result: null,
};

function renderBoard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Scoreboard matchId="demo" />
    </QueryClientProvider>,
  );
}

const respond = (body: unknown, status = 200) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('Scoreboard', () => {
  it('shows a skeleton while loading', () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}));
    renderBoard();
    expect(screen.getByRole('status', { name: /loading the score/i })).toBeInTheDocument();
  });

  it('shows the batting side, score, overs, run rate and target', async () => {
    respond({ matches: [demo] });
    renderBoard();
    expect(await screen.findByText('CHE')).toBeInTheDocument();
    expect(screen.getByText('112/3')).toBeInTheDocument();
    expect(screen.getByText('14.4 overs')).toBeInTheDocument();
    expect(screen.getByText('Run rate 7.64')).toBeInTheDocument();
    expect(screen.getByText('Need 56 from 32 balls')).toBeInTheDocument();
  });

  it('shows the result once the match is over', async () => {
    respond({ matches: [{ ...demo, complete: true, result: { winnerTeamId: 'che', text: 'Chennai Comets won by 4 wickets' } }] });
    renderBoard();
    expect(await screen.findByText('Chennai Comets won by 4 wickets')).toBeInTheDocument();
    expect(screen.queryByText(/^Need/)).not.toBeInTheDocument();
  });

  it('offers a retry when loading fails, and recovers', async () => {
    const fetch = respond({ error: { code: 'INTERNAL', message: 'Something went wrong.' } }, 500);
    renderBoard();
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load the score/i);

    fetch.mockResolvedValue(new Response(JSON.stringify({ matches: [demo] })));
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('112/3')).toBeInTheDocument();
  });

  it('says so when the match is not live yet', async () => {
    respond({ matches: [] });
    renderBoard();
    expect(await screen.findByText(/match hasn't started/i)).toBeInTheDocument();
  });
});
