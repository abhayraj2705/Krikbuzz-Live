import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { Announcer } from './Announcer.tsx';
import { ConnectionBanner } from './ConnectionBanner.tsx';
import { makeBall } from './test-balls.ts';

const at = new Date(2026, 11, 22, 10, 42, 5).getTime();

describe('ConnectionBanner', () => {
  it('shows nothing while live or on the first connection', () => {
    const { container, rerender } = render(<ConnectionBanner status="live" lastBallAt={at} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ConnectionBanner status="connecting" lastBallAt={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says it is reconnecting', () => {
    render(<ConnectionBanner status="reconnecting" lastBallAt={at} />);
    expect(screen.getByRole('status')).toHaveTextContent(/reconnecting/i);
  });

  it('says it is offline, with the time of the last update', () => {
    render(<ConnectionBanner status="offline" lastBallAt={at} />);
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(/offline/i);
    expect(banner).toHaveTextContent(`Last updated ${new Date(at).toLocaleTimeString()}`);
  });

  it('leaves out the time when nothing has arrived yet', () => {
    render(<ConnectionBanner status="offline" lastBallAt={null} />);
    expect(screen.getByRole('status')).not.toHaveTextContent(/last updated/i);
  });
});

describe('Announcer', () => {
  beforeEach(() => localStorage.clear());

  const wicket = makeBall({
    seq: 2,
    commentary: 'Bowled him!',
    wicket: { kind: 'bowled', playerOutId: 'p1', bowlerCredited: true, newBatterId: 'p3', strikerAfterId: 'p3' },
  });
  const dot = makeBall({ seq: 3, overText: '0.3', commentary: 'Defended.' });

  it('has one polite status line that reads out wickets', () => {
    render(<Announcer ball={wicket} />);
    const line = screen.getByRole('status');
    expect(line).toHaveAttribute('aria-live', 'polite');
    expect(line).toHaveTextContent('Wicket. Bowled him!');
  });

  it('stays quiet on an ordinary ball by default', () => {
    render(<Announcer ball={dot} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('reads every ball once the fan asks, and remembers the choice', async () => {
    const { unmount } = render(<Announcer ball={dot} />);
    await userEvent.click(screen.getByRole('checkbox', { name: /announce every ball/i }));
    expect(screen.getByRole('status')).toHaveTextContent('0.3: Defended.');
    unmount();

    render(<Announcer ball={dot} />);
    expect(screen.getByRole('checkbox', { name: /announce every ball/i })).toBeChecked();
  });
});
