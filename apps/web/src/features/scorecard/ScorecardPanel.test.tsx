import type { BallMessage, OverStat, ScorecardReply } from '@krikbuzz/contracts';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/render.tsx';
import { makeBall } from '../feed/test-balls.ts';
import { makeScorecard } from '../matches/test-scorecard.ts';
import { runsAt, sidesOf, ticksTo } from './chart-data.ts';
import { dismissalText, liveCard } from './live-card.ts';
import { ScorecardPanel } from './ScorecardPanel.tsx';

const over = (n: number, runs: number, wickets = 0): OverStat => ({ over: n, runs, wickets });

/** Mumbai 167/6, Chennai 112/3 after 14.4, with three overs each to draw. */
function card(): ScorecardReply {
  const base = makeScorecard();
  return {
    ...base,
    innings: base.innings.map((i) => ({
      ...i,
      overs: i.number === 1 ? [over(1, 8), over(2, 3, 1), over(3, 14)] : [over(1, 5), over(2, 12), over(3, 1, 2)],
    })),
  };
}
const next: BallMessage = makeBall({
  seq: 121,
  loop: 3,
  innings: 2,
  over: 15,
  strikerId: 'q3',
  strikerName: 'L. Venkat',
  nonStrikerId: 'q4',
  bowlerId: 'p1',
  bowlerName: 'A. Rao',
  runs: 4,
  batRuns: 4,
  score: { runs: 116, wickets: 3, legalBalls: 89, overs: '14.5', runRate: 7.82, target: 168 },
});

function show(reply: ScorecardReply = card(), balls: BallMessage[] = []) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(new Response(JSON.stringify(reply))));
  renderWithProviders(<ScorecardPanel matchId="demo" balls={balls} />);
}

beforeEach(() => localStorage.clear());

describe('ScorecardPanel', () => {
  it('opens on the innings in play, and shows the other when asked', async () => {
    show();
    const batting = within(await screen.findByRole('table', { name: 'Chennai Comets batting' }));
    expect(batting.getByRole('row', { name: /H. Raghavan/ })).toHaveTextContent('H. Raghavancaught b A. Rao302021150.0');
    expect(batting.getByRole('row', { name: /L. Venkat/ })).toHaveTextContent('batting');
    expect(screen.getByRole('table', { name: 'Bowling to Chennai Comets' })).toHaveTextContent('A. Rao2.40221');
    await userEvent.click(screen.getByRole('button', { name: 'MUM 167/6' }));
    expect(screen.getByRole('table', { name: 'Mumbai Monsoons batting' })).toBeInTheDocument();
  });

  it('adds a live ball to the card, so it agrees with the scoreboard', async () => {
    show(card(), [next]);
    expect(await screen.findByRole('row', { name: /L. Venkat/ })).toHaveTextContent('45');
    expect(screen.getByText('Total 116/3')).toBeInTheDocument();
  });

  it('draws the run race and the runs per over, and reads out the over pointed at', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Graphs' }));
    expect(screen.getByRole('img', { name: 'Total runs by over. MUM 167/6, over 3; CHE 112/3, over 3. Target 168.' })).toBeInTheDocument();
    const bars = screen.getByRole('img', { name: /Runs in each over by MUM/ });
    expect(bars.querySelectorAll('path')).toHaveLength(3);
    expect(bars.querySelectorAll('circle')).toHaveLength(1);
    const figure = within(screen.getByText('Runs per over: MUM').closest('figure')!);
    expect(figure.getByText('14 runs')).toBeInTheDocument(); // the newest over, until one is picked
    fireEvent.pointerDown(bars, { clientX: 30 + (310 / 20) * 1.5 });
    expect(figure.getByText('3 runs, 1 wicket')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: /by over/, hidden: true })).toHaveTextContent('14 runs (25/1)');
  });

  it('says so when there is nothing to draw, as with a card from an older server', async () => {
    show(makeScorecard());
    await userEvent.click(await screen.findByRole('button', { name: 'Graphs' }));
    expect(screen.getByText(/nothing to draw yet/)).toBeInTheDocument();
  });
});

describe('the numbers behind it', () => {
  it('starts a new over with a live ball, and ends its line part way', () => {
    const live = liveCard(card(), [next]);
    expect(live.innings[1]!.overs!.at(-1)).toEqual(over(15, 4));
    expect(sidesOf(live)[1]!.points.at(-1)).toMatchObject({ x: 89 / 6, runs: 22 });
    expect(live.innings[0]).toEqual(card().innings[0]);
  });

  it('counts live extras', () => {
    const wide = { ...next, runs: 1, batRuns: 0, extras: 1, extraType: 'wide' as const, legal: false };
    expect(liveCard(card(), [wide]).innings[1]!.extras).toMatchObject({ wide: 1, total: 1 });
  });

  it('keeps a team its colour whichever side bats first', () => {
    const swapped = card();
    swapped.innings.reverse();
    swapped.teams.reverse();
    const colors = (c: ScorecardReply) => Object.fromEntries(sidesOf(c).map((s) => [s.team, s.color]));
    expect(colors(swapped)).toEqual(colors(card()));
  });

  it('reads a total off a line between overs', () => {
    const [mum] = sidesOf(card());
    expect([runsAt(mum!, 0), runsAt(mum!, 1.5), runsAt(mum!, 3), runsAt(mum!, 9)]).toEqual([0, 9.5, 25, 25]);
  });

  it('picks round ticks that cover the largest value', () => {
    expect(ticksTo(168)).toEqual([0, 50, 100, 150, 200]);
    expect(ticksTo(6)).toEqual([0, 2, 4, 6]);
  });

  it('words each dismissal', () => {
    const out = (kind: 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout', bowlerName: string | null = 'K. Iqbal') => dismissalText({ kind, bowlerName });
    expect([out('bowled'), out('caught'), out('lbw'), out('stumped'), out('runout', null), dismissalText(null)]).toEqual([
      'b K. Iqbal',
      'caught b K. Iqbal',
      'lbw b K. Iqbal',
      'stumped b K. Iqbal',
      'run out',
      'not out',
    ]);
  });
});
