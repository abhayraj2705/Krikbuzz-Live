import type { InningsSummary } from '@krikbuzz/contracts';
import { useState } from 'react';

const ORDINAL = ['', 'First', 'Second'];

/**
 * The newest finished innings in three lines, above the feed: the top batter, the best bowler and the
 * costliest over. Every figure comes from the stored balls; AI wording is marked. A fan can hide it, and it
 * stays hidden for that innings, even when the AI's wording replaces the template.
 */
export function InningsSummaryCard({ summary }: { summary: InningsSummary | undefined }) {
  const [hidden, setHidden] = useState<string | null>(null);
  if (!summary) return null;
  const key = `${summary.loop}:${summary.innings}`;
  if (hidden === key) return null;
  const { battingTeam, score } = summary;
  const title = `${ORDINAL[summary.innings]} innings, match ${summary.loop}`;
  return (
    <section aria-labelledby="innings-summary" className="mx-4 my-2 rounded-md border border-rule bg-white px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 id="innings-summary" className="text-sm font-semibold text-muted">
            {title}
            {summary.source === 'ai' && (
              <span className="ml-2 text-xs font-normal" title="Worded by AI from the stored figures">
                <span aria-hidden="true">AI</span>
                <span className="sr-only">(worded by AI)</span>
              </span>
            )}
          </h3>
          <p className="font-board text-xl font-bold">{`${battingTeam.shortName} ${score.runs}/${score.wickets} (${score.overs})`}</p>
        </div>
        <button
          type="button"
          onClick={() => setHidden(key)}
          aria-label="Hide the innings summary"
          className="-mt-1 -mr-2 flex min-h-11 min-w-11 items-center justify-center rounded text-sm font-semibold underline underline-offset-2"
        >
          Hide
        </button>
      </div>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm">
        {summary.lines.map((line, i) => (
          <li key={`${summary.highlights[i]?.kind ?? i}`}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
