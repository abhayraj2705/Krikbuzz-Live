import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Feed } from './Feed.tsx';
import { makeBall } from './test-balls.ts';

const balls = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => makeBall({ seq: from + i, overText: `0.${from + i}`, commentary: `Ball ${from + i}` }));

/** jsdom has no layout, so give the scroll box a height and a content height we control. */
function fakeLayout(box: HTMLElement, layout: { content: number; height: number }) {
  Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => layout.content });
  Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => layout.height });
}

function scrollTo(box: HTMLElement, top: number) {
  box.scrollTop = top;
  fireEvent.scroll(box);
}

describe('Feed', () => {
  it('shows skeletons while the first connection opens', () => {
    render(<Feed balls={[]} status="connecting" />);
    expect(screen.getByRole('status', { name: /loading the feed/i })).toBeInTheDocument();
  });

  it('explains what will appear when there are no balls yet', () => {
    render(<Feed balls={[]} status="live" />);
    expect(screen.getByText(/each ball appears here as it is bowled/i)).toBeInTheDocument();
  });

  it('shows each ball with its label and commentary, oldest first', () => {
    render(<Feed balls={balls(1, 3)} status="live" />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('0.1');
    expect(items[2]).toHaveTextContent('Ball 3');
  });

  it('marks a live AI line, and only that', () => {
    const live = makeBall({ seq: 2, commentary: 'Menon drives.', commentarySource: 'live' });
    render(<Feed balls={[makeBall({ seq: 1, commentary: 'Bank.' }), live]} status="live" />);
    const items = screen.getAllByRole('listitem');
    expect(items[1]).toHaveTextContent('Menon drives.');
    expect(within(items[1]!).getByTitle('Written live by AI')).toHaveTextContent('(AI commentary)');
    expect(within(items[0]!).queryByTitle('Written live by AI')).toBeNull();
  });

  it('marks the end of an over with its runs and the score', () => {
    const end = makeBall({
      seq: 6,
      over: 1,
      overText: '0.6',
      overComplete: true,
      overRuns: 9,
      score: { runs: 9, wickets: 1, legalBalls: 6, overs: '1.0', runRate: 9, target: null },
    });
    render(<Feed balls={[end]} status="live" />);
    expect(screen.getByText('End of over 1 · 9 runs · 9/1')).toBeInTheDocument();
  });

  it('is not a live region, so screen readers are not flooded', () => {
    render(<Feed balls={balls(1, 3)} status="live" />);
    const box = screen.getByRole('region', { name: /ball by ball/i });
    expect(box.closest('[aria-live]')).toBeNull();
    expect(box.querySelector('[aria-live]')).toBeNull();
  });

  it('can be scrolled with the keyboard', () => {
    render(<Feed balls={balls(1, 3)} status="live" />);
    expect(screen.getByRole('region', { name: /ball by ball/i })).toHaveAttribute('tabindex', '0');
  });

  it('follows new balls while the fan is at the bottom', () => {
    const { rerender } = render(<Feed balls={balls(1, 10)} status="live" />);
    const box = screen.getByRole('region', { name: /ball by ball/i });
    const layout = { content: 1000, height: 300 };
    fakeLayout(box, layout);
    scrollTo(box, 700); // at the bottom

    layout.content = 1100;
    rerender(<Feed balls={balls(1, 11)} status="live" />);
    expect(box.scrollTop).toBe(1100);
    expect(screen.queryByRole('button', { name: /new ball/i })).not.toBeInTheDocument();
  });

  it('does not move once the fan has scrolled up, and offers a "new balls" button instead', async () => {
    const { rerender } = render(<Feed balls={balls(1, 10)} status="live" />);
    const box = screen.getByRole('region', { name: /ball by ball/i });
    const layout = { content: 1000, height: 300 };
    fakeLayout(box, layout);
    scrollTo(box, 200); // reading older balls

    layout.content = 1200;
    rerender(<Feed balls={balls(1, 12)} status="live" />);
    expect(box.scrollTop).toBe(200);

    await userEvent.click(screen.getByRole('button', { name: '2 new balls' }));
    expect(box.scrollTop).toBe(1200);
    expect(box).toHaveFocus();
    fireEvent.scroll(box);
    expect(screen.queryByRole('button', { name: /new ball/i })).not.toBeInTheDocument();
  });

  it('jumps to the newest ball when its tab is shown again, as a hidden box cannot scroll', () => {
    const { rerender } = render(<Feed balls={balls(1, 10)} status="live" active={false} />);
    const box = screen.getByRole('region', { name: /ball by ball/i });
    fakeLayout(box, { content: 1000, height: 300 });
    box.scrollTop = 0; // where a box shown again starts
    rerender(<Feed balls={balls(1, 10)} status="live" active />);
    expect(box.scrollTop).toBe(1000);
  });

  it('counts one new ball in the singular', () => {
    const { rerender } = render(<Feed balls={balls(1, 10)} status="live" />);
    const box = screen.getByRole('region', { name: /ball by ball/i });
    fakeLayout(box, { content: 1000, height: 300 });
    scrollTo(box, 0);
    rerender(<Feed balls={balls(1, 11)} status="live" />);
    expect(screen.getByRole('button', { name: '1 new ball' })).toBeInTheDocument();
  });

  it('scrolling back to the bottom by hand hides the button', () => {
    const { rerender } = render(<Feed balls={balls(1, 10)} status="live" />);
    const box = screen.getByRole('region', { name: /ball by ball/i });
    const layout = { content: 1000, height: 300 };
    fakeLayout(box, layout);
    scrollTo(box, 0);
    layout.content = 1100;
    rerender(<Feed balls={balls(1, 11)} status="live" />);
    expect(screen.getByRole('button', { name: '1 new ball' })).toBeInTheDocument();

    scrollTo(box, 800);
    expect(screen.queryByRole('button', { name: /new ball/i })).not.toBeInTheDocument();
  });
});
