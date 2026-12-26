import confetti from 'canvas-confetti';
import { render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Celebration } from './Celebration.tsx';
import type { Moment } from './moments.ts';

const anchor = createRef<HTMLElement>();
const six: Moment = { kind: 'six', seq: 5, batter: 'V. Menon', bowler: 'E. Narayan' };
const scene = () => document.querySelector('[data-moment]')?.getAttribute('data-moment') ?? null;

/** Short scenes, so tests wait on real time. */
const quick = { six: 50, four: 50, wicket: 50, win: 3000 };

beforeEach(() => {
  vi.mocked(confetti).mockClear();
});

describe('Celebration', () => {
  it('plays a six with confetti, then clears itself', async () => {
    render(<Celebration moment={six} anchor={anchor} durations={quick} />);
    expect(scene()).toBe('six');
    expect(screen.getByText('V. Menon hits E. Narayan over the rope')).toBeInTheDocument();
    expect(confetti).toHaveBeenCalled();
    await waitFor(() => expect(scene()).toBeNull());
  });

  it('plays a four and a wicket', () => {
    const { rerender } = render(<Celebration moment={{ ...six, kind: 'four', seq: 6 }} anchor={anchor} />);
    expect(scene()).toBe('four');
    rerender(<Celebration moment={{ kind: 'wicket', seq: 7, batter: 'V. Menon', bowler: 'E. Narayan', how: 'Bowled' }} anchor={anchor} />);
    expect(screen.getByText('Out')).toBeInTheDocument();
    expect(screen.getByText('V. Menon, bowled by E. Narayan')).toBeInTheDocument();
  });

  it('plays a win over the whole page with fireworks and the result', async () => {
    render(
      <Celebration
        moment={{ kind: 'win', seq: 9, winnerTeamId: 'che', headline: 'Chennai Comets win!' }}
        resultText="Chennai Comets won by 4 wickets"
        anchor={anchor}
        durations={quick}
      />,
    );
    expect(scene()).toBe('win');
    expect(screen.getByText('Chennai Comets win!')).toBeInTheDocument();
    expect(screen.getByText('Chennai Comets won by 4 wickets')).toBeInTheDocument();
    const shells = vi.mocked(confetti).mock.calls.length;
    await waitFor(() => expect(vi.mocked(confetti).mock.calls.length).toBeGreaterThan(shells));
  });

  it('is decoration only: hidden from screen readers, and plays each ball once', async () => {
    const { container, rerender } = render(<Celebration moment={six} anchor={anchor} durations={quick} />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    await waitFor(() => expect(scene()).toBeNull());
    rerender(<Celebration moment={{ ...six }} anchor={anchor} durations={quick} />);
    expect(scene()).toBeNull();
  });

  it('shows nothing without a moment', () => {
    render(<Celebration moment={null} anchor={anchor} />);
    expect(scene()).toBeNull();
  });
});
