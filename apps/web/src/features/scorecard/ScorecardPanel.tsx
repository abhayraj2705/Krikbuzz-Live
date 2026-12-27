import type { BallMessage } from '@krikbuzz/contracts';
import { useMemo, useState } from 'react';
import { ErrorState } from '../../shared/ui/ErrorState.tsx';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { useScorecard } from '../matches/api.ts';
import { sidesOf } from './chart-data.ts';
import { OverBars, OversTable, RunRace } from './Charts.tsx';
import { InningsTables } from './InningsTables.tsx';
import { liveCard } from './live-card.ts';

const VIEWS = [
  { id: 'card', label: 'Batting and bowling' },
  { id: 'graphs', label: 'Graphs' },
] as const;

/** The whole match on paper: each innings' batting and bowling, or graphs of how the runs came. Live balls keep it current. */
export function ScorecardPanel({ matchId, balls }: { matchId: string; balls: BallMessage[] }) {
  const { data, isPending, refetch } = useScorecard(matchId);
  const card = useMemo(() => data && liveCard(data, balls), [data, balls]);
  const [view, setView] = useState<'card' | 'graphs'>('card');
  // Null follows the match: the innings being played.
  const [picked, setPicked] = useState<number | null>(null);

  if (isPending) {
    return (
      <div role="status" aria-label="Loading the scorecard" className="flex flex-col gap-3">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (!card) return <ErrorState message="The scorecard did not load." onRetry={() => void refetch()} />;

  const innings = card.innings.find((i) => i.number === picked) ?? card.innings.find((i) => i.number === card.current.innings);
  const sides = sidesOf(card);
  const most = Math.max(6, ...sides.flatMap((s) => s.overs.map((o) => o.runs)));
  return (
    <section aria-labelledby="scorecard-title" className="flex flex-col gap-3">
      <h2 id="scorecard-title" className="sr-only">
        Scorecard
      </h2>
      <div role="group" aria-label="Show" className="flex gap-2">
        {VIEWS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className={`min-h-11 flex-1 rounded-sm border px-3 text-sm font-semibold ${
              view === id ? 'border-board bg-board text-chalk' : 'border-rule bg-white text-ink hover:border-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {view === 'card' ? (
        <>
          {card.innings.length > 1 && (
            <div role="group" aria-label="Innings" className="flex border-b border-rule">
              {card.innings.map((i) => {
                const on = i === innings;
                const team = card.teams.find((t) => t.id === i.battingTeam.id);
                return (
                  <button
                    key={i.number}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked(i.number)}
                    className={`-mb-px min-h-11 flex-1 border-b-2 text-sm font-semibold ${on ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'}`}
                  >
                    {`${team?.shortName ?? i.battingTeam.name} ${i.score.runs}/${i.score.wickets}`}
                  </button>
                );
              })}
            </div>
          )}
          {innings && <InningsTables innings={innings} inPlay={!card.complete && innings.number === card.current.innings} />}
        </>
      ) : sides.length === 0 ? (
        <p className="py-4 text-muted">There is nothing to draw yet. The graphs start with the first over.</p>
      ) : (
        <>
          <RunRace sides={sides} target={card.innings.find((i) => i.number === 2)?.score.target ?? null} />
          {sides.map((side) => (
            <OverBars key={side.innings} side={side} max={most} />
          ))}
          <OversTable sides={sides} />
        </>
      )}
    </section>
  );
}
