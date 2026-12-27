import type { BallMessage, MatchListItem, ScorecardReply, Score } from '@krikbuzz/contracts';
import { ErrorState } from '../../shared/ui/ErrorState.tsx';
import { Skeleton } from '../../shared/ui/Skeleton.tsx';
import { BallBadge } from '../feed/BallBadge.tsx';
import { useMatch, useScorecard } from './api.ts';
import { type Crease, liveCrease } from './live-crease.ts';

const BALLS_IN_INNINGS = 120;
const ORDINAL = ['', 'first', 'second'];

interface ScoreboardProps {
  matchId: string;
  /** The newest ball from the live feed. Used when it is newer than the match reply and in the same innings. */
  latest?: BallMessage | null;
  /** The balls of the current over, from the live feed. */
  thisOver?: BallMessage[];
  /** Every ball the feed holds, to keep the batters and bowler current between scorecard fetches. */
  balls?: BallMessage[];
  /** On a phone, leave out the players and this over, to give the panel below more room. */
  compact?: boolean;
}

/** The live ball's score, if it carries on from the match reply. A new innings waits for the reply, which names the batting side. */
function liveScore(match: MatchListItem, latest: BallMessage | null): Score {
  const carriesOn = latest && latest.loop === match.loop && latest.innings === match.innings && latest.seq > match.lastSeq;
  return carriesOn ? latest.score : match.score;
}

/**
 * The batting total, each figure on its own plate like the slotted numbers of a ground's board.
 * Read as one piece of text, so "112/3" is what a screen reader hears.
 */
function Plates({ runs, wickets }: { runs: number; wickets: number }) {
  return (
    <span className="flex items-end gap-1 font-board font-semibold">
      <span className="sr-only">{`${runs}/${wickets}`}</span>
      {[...String(runs)].map((digit, i) => (
        <span
          key={`${i}-${digit}`}
          aria-hidden="true"
          className="flex h-10 w-8 items-center justify-center rounded-sm bg-board-deep text-3xl leading-none text-chalk sm:h-16 sm:w-11 sm:text-6xl"
        >
          {digit}
        </span>
      ))}
      <span aria-hidden="true" className="pb-1 pl-0.5 text-2xl leading-none text-chalk-dim sm:text-3xl">
        /
      </span>
      <span aria-hidden="true" className="flex h-8 w-6 items-center justify-center rounded-sm bg-board-deep text-xl leading-none text-chalk sm:h-10 sm:w-8 sm:text-3xl">
        {wickets}
      </span>
    </span>
  );
}

interface SideProps {
  team: MatchListItem['teams'][number];
  batting: boolean;
  won: boolean;
  /** Null for a side yet to bat. Wickets are null when only the target gives the total. */
  score: { runs: number; wickets: number | null; overs: string | null } | null;
}

function Side({ team, batting, won, score }: SideProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className={`font-board text-2xl leading-tight font-bold ${batting ? 'text-chalk' : 'text-chalk-dim'}`}>
          {team.shortName}
          {won && <span className="ml-2 align-middle font-sans text-sm font-semibold text-boundary">Won</span>}
        </p>
        <p className="hidden truncate text-sm text-chalk-dim sm:block">{team.name}</p>
      </div>
      {score === null ? (
        <p className="text-sm text-chalk-dim">Yet to bat</p>
      ) : batting && score.wickets !== null ? (
        <div className="flex shrink-0 items-end gap-2 sm:gap-3">
          <Plates runs={score.runs} wickets={score.wickets} />
          {score.overs && <p className="pb-0.5 font-board text-xl text-chalk-dim">{`(${score.overs})`}</p>}
        </div>
      ) : (
        <p className="flex items-baseline gap-2 font-board">
          <span className="text-2xl font-semibold text-chalk-dim sm:text-3xl">
            {score.wickets === null ? String(score.runs) : `${score.runs}/${score.wickets}`}
          </span>
          {score.overs && <span className="text-lg text-chalk-dim">{`(${score.overs})`}</span>}
        </p>
      )}
    </div>
  );
}

/** Batters as a ground's board shows them: name and runs, with balls beside. The bowler in overs-maidens-runs-wickets. */
function CreaseBoard({ crease }: { crease: Crease }) {
  return (
    <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
      <table className="w-full">
        <caption className="sr-only">Batters at the crease</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Batter</th>
            <th scope="col">Runs</th>
            <th scope="col">Balls</th>
          </tr>
        </thead>
        <tbody>
          {crease.batters.map((b) => (
            <tr key={b.id} className={b.onStrike ? 'text-chalk' : 'text-chalk-dim'}>
              <th scope="row" className="py-0.5 text-left font-medium">
                {b.name}
                {b.onStrike && (
                  <>
                    <span aria-hidden="true" className="ml-1 text-boundary">
                      *
                    </span>
                    <span className="sr-only"> (on strike)</span>
                  </>
                )}
              </th>
              <td className="w-12 text-right font-board text-2xl leading-none font-semibold">{b.runs}</td>
              <td className="w-12 text-right font-board text-lg text-chalk-dim">{`(${b.balls})`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {crease.bowler && (
        <table className="w-full self-start">
          <caption className="sr-only">Bowler</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Bowler</th>
              <th scope="col">Overs, maidens, runs and wickets</th>
            </tr>
          </thead>
          <tbody>
            <tr className="text-chalk">
              <th scope="row" className="py-0.5 text-left font-medium">
                {crease.bowler.name}
              </th>
              <td className="text-right font-board text-2xl leading-none font-semibold">
                {`${crease.bowler.overs}-${crease.bowler.maidens}-${crease.bowler.runs}-${crease.bowler.wickets}`}
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  );
}

function ThisOver({ balls }: { balls: BallMessage[] }) {
  return (
    <div className="flex items-center gap-3">
      <span className="shrink-0 text-sm text-chalk-dim">This over</span>
      <ol aria-label="This over" className="flex flex-wrap gap-1">
        {balls.map((ball) => (
          <li key={ball.seq}>
            <BallBadge ball={ball} tone="board" />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Each side's line: the live score for the side batting, the card's total for a side that has batted. */
function sideScores(match: MatchListItem, score: Score, card: ScorecardReply | undefined): SideProps['score'][] {
  return match.teams.map((team) => {
    if (team.id === match.battingTeamId) return { runs: score.runs, wickets: score.wickets, overs: score.overs };
    const innings = card?.loop === match.loop ? card.innings.find((i) => i.battingTeam.id === team.id) : undefined;
    if (innings) return { runs: innings.score.runs, wickets: innings.score.wickets, overs: innings.score.overs };
    // Without the card, the target still gives the first innings total.
    if (match.innings === 2 && score.target !== null) return { runs: score.target - 1, wickets: null, overs: null };
    return null;
  });
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The match at a glance, laid out like the board at a ground: both sides, the total, the chase, who is in and
 * who is bowling, and this over. Live balls keep it current; the match reply and the scorecard fill in the rest.
 */
export function Scoreboard({ matchId, latest = null, thisOver = [], balls = [], compact = false }: ScoreboardProps) {
  const { data: match, isPending, isError, refetch } = useMatch(matchId);
  const { data: card } = useScorecard(matchId);

  if (isPending) {
    return (
      <div role="status" aria-label="Loading the score" className="flex flex-col gap-4 p-5">
        <Skeleton tone="board" className="h-4 w-40" />
        <Skeleton tone="board" className="h-16 w-full" />
        <Skeleton tone="board" className="h-10 w-full" />
      </div>
    );
  }
  // A failed fetch with a score already on screen, or saved from an earlier visit, keeps showing that score:
  // the banner above says how old it is.
  if (isError && match === undefined) {
    return (
      <div className="p-4">
        <ErrorState message="We couldn't load the score. Check your connection, then try again." onRetry={() => void refetch()} />
      </div>
    );
  }
  if (!match) {
    return <p className="p-5 text-chalk">The match hasn't started yet. The score appears here with the first ball.</p>;
  }

  const score = liveScore(match, latest);
  const batting = match.teams.find((t) => t.id === match.battingTeamId);
  const sides = sideScores(match, score, card);
  const over = thisOver.filter((b) => b.loop === match.loop && b.innings === match.innings);
  const ballsLeft = BALLS_IN_INNINGS - score.legalBalls;
  const need = score.target === null ? null : score.target - score.runs;
  const requiredRate = need !== null && ballsLeft > 0 ? ((need * 6) / ballsLeft).toFixed(2) : null;
  const crease = card && !match.complete ? liveCrease(card, balls) : null;
  const extras = compact ? 'hidden sm:block' : '';
  const winner = match.complete ? match.result?.winnerTeamId : undefined;

  return (
    <section aria-label="Scoreboard" className="flex flex-col gap-2 px-4 py-3 sm:gap-4 sm:p-5">
      <h2 className="sr-only">{match.name}</h2>
      <p className="flex items-center gap-3 text-sm text-chalk-dim">
        {match.complete ? (
          <span className="font-semibold text-chalk">Result</span>
        ) : (
          <span className="flex items-center gap-1.5 font-semibold text-chalk">
            <span aria-hidden="true" className="live-dot size-2 rounded-full bg-leather" />
            Live
          </span>
        )}
        <span>{`Match ${match.loop}, ${ORDINAL[match.innings]} innings`}</span>
      </p>

      <div className="flex flex-col gap-1 sm:gap-3">
        {match.teams.map((team, i) => (
          <Side
            key={team.id}
            team={team}
            batting={!match.complete && team.id === match.battingTeamId}
            won={winner === team.id}
            score={sides[i]!}
          />
        ))}
      </div>

      <div className="flex flex-col border-t border-chalk/15 pt-2 sm:gap-1 sm:pt-3">
        {match.complete && match.result ? (
          <p className="text-lg font-semibold text-chalk">{match.result.text}</p>
        ) : need !== null ? (
          <p className="text-lg font-semibold text-chalk">{`${batting?.shortName ?? 'They'} need ${plural(need, 'run')} from ${plural(ballsLeft, 'ball')}`}</p>
        ) : (
          <p className="text-chalk">{`${batting?.name ?? 'The side'} batting first`}</p>
        )}
        <p className="flex flex-wrap gap-x-5 text-sm text-chalk-dim">
          <span>
            Run rate <span className="font-semibold text-chalk tabular-nums">{score.runRate.toFixed(2)}</span>
          </span>
          {requiredRate && (
            <span>
              Required <span className="font-semibold text-chalk tabular-nums">{requiredRate}</span>
            </span>
          )}
          {score.target !== null && (
            <span>
              Target <span className="font-semibold text-chalk tabular-nums">{score.target}</span>
            </span>
          )}
        </p>
      </div>

      {crease && crease.batters.length > 0 && (
        <div className={`${extras} border-t border-chalk/15 pt-2 sm:pt-3`}>
          <CreaseBoard crease={crease} />
        </div>
      )}

      {over.length > 0 && (
        <div className={`${extras} border-t border-chalk/15 pt-2 sm:pt-3`}>
          <ThisOver balls={over} />
        </div>
      )}
    </section>
  );
}
