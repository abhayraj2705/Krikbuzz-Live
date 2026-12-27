import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { InningsSummaryCard } from './InningsSummaryCard.tsx';
import { makeSummary } from './test-summary.ts';

describe('InningsSummaryCard', () => {
  it('shows the innings total and its three highlights', () => {
    render(<InningsSummaryCard summary={makeSummary()} />);
    const card = screen.getByRole('region', { name: 'First innings, match 3' });
    expect(card).toHaveTextContent('MUM 173/3 (20.0)');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(makeSummary().lines);
    expect(screen.queryByText('(worded by AI)')).toBeNull();
  });

  it('marks AI wording', () => {
    render(<InningsSummaryCard summary={makeSummary({ source: 'ai' })} />);
    expect(screen.getByText('(worded by AI)')).toBeInTheDocument();
  });

  it('stays hidden for that innings once hidden, even when the AI wording arrives, but shows the next', async () => {
    const { rerender } = render(<InningsSummaryCard summary={makeSummary()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Hide the innings summary' }));
    expect(screen.queryByRole('region')).toBeNull();
    rerender(<InningsSummaryCard summary={makeSummary({ source: 'ai' })} />);
    expect(screen.queryByRole('region')).toBeNull();
    rerender(<InningsSummaryCard summary={makeSummary({ innings: 2 })} />);
    expect(screen.getByRole('region', { name: 'Second innings, match 3' })).toBeInTheDocument();
  });

  it('shows nothing before any innings has ended', () => {
    const { container } = render(<InningsSummaryCard summary={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
