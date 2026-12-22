import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { TabList } from './Tabs.tsx';

const tabs = [
  { id: 'feed', label: 'Feed' },
  { id: 'predict', label: 'Predict' },
  { id: 'board', label: 'Leaderboard' },
];

function Harness() {
  const [selected, setSelected] = useState('feed');
  return (
    <>
      <TabList label="Match" tabs={tabs} selected={selected} onSelect={setSelected} idPrefix="t" />
      <p>{`showing ${selected}`}</p>
    </>
  );
}

describe('TabList', () => {
  it('marks the selected tab and points it at its panel', () => {
    render(<Harness />);
    const feed = screen.getByRole('tab', { name: 'Feed' });
    expect(feed).toHaveAttribute('aria-selected', 'true');
    expect(feed).toHaveAttribute('aria-controls', 't-panel-feed');
    expect(screen.getByRole('tab', { name: 'Predict' })).toHaveAttribute('aria-selected', 'false');
  });

  it('is one tab stop: only the selected tab is in the tab order', () => {
    render(<Harness />);
    expect(screen.getByRole('tab', { name: 'Feed' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Predict' })).toHaveAttribute('tabindex', '-1');
  });

  it('moves with the arrow keys, wrapping, and with Home and End', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('tab', { name: 'Feed' }));
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Predict' })).toHaveFocus();
    expect(screen.getByText('showing predict')).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Feed' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Leaderboard' })).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(screen.getByText('showing feed')).toBeInTheDocument();
    await userEvent.keyboard('{End}');
    expect(screen.getByText('showing board')).toBeInTheDocument();
  });

  it('selects on click', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('tab', { name: 'Leaderboard' }));
    expect(screen.getByText('showing board')).toBeInTheDocument();
  });
});
