import { oversText, scoreOf } from './engine.ts';
import type { BallFacts, MatchState, Score } from './types.ts';

/** The fields of a stored ball the costliest over needs. */
export type HighlightBall = Pick<BallFacts, 'innings' | 'over' | 'runs' | 'bowlerId' | 'bowlerName'>;

export type Highlight =
  | { kind: 'batter'; playerId: string; name: string; runs: number; balls: number; fours: number; sixes: number }
  | { kind: 'bowler'; playerId: string; name: string; wickets: number; runs: number; overs: string }
  /** Team runs in the over, extras included. */
  | { kind: 'over'; over: number; runs: number; bowlerId: string; bowlerName: string };

export interface InningsHighlights {
  innings: 1 | 2;
  battingTeam: { id: string; name: string; shortName: string };
  score: Score;
  /** Always three, in this order: the top batter, the best bowler and the costliest over. */
  highlights: [Highlight, Highlight, Highlight];
}

/**
 * The three highlights of a finished innings, all taken from stored data: the batter and bowler figures from
 * the state the stored balls fold into, the over from the balls themselves. Nothing is estimated, so an AI
 * that only rewords them cannot get a figure wrong.
 *
 * - Top batter: most runs, then fewest balls, then whoever batted first.
 * - Best bowler: most wickets, then fewest runs conceded. With no wickets, fewest runs per ball, from those
 *   who bowled at least an over, then the most balls bowled.
 * - Costliest over: most team runs, extras included, then the earlier over.
 */
export function inningsHighlights(state: MatchState, innings: 1 | 2, balls: readonly HighlightBall[]): InningsHighlights {
  const inn = state.innings[innings - 1];
  if (!inn) throw new Error(`Innings ${innings} has not started`);
  const team = state.teams.find((t) => t.id === inn.battingTeamId)!;

  const batter = [...inn.batters].sort((x, y) => y.runs - x.runs || x.balls - y.balls)[0]!; // stable: batting order

  const anyWickets = inn.bowlers.some((b) => b.wickets > 0);
  const regular = inn.bowlers.filter((b) => b.legalBalls >= 6);
  const pool = anyWickets || regular.length === 0 ? inn.bowlers : regular;
  const bowler = [...pool].sort((x, y) =>
    anyWickets
      ? y.wickets - x.wickets || x.runs - y.runs
      : x.runs / Math.max(1, x.legalBalls) - y.runs / Math.max(1, y.legalBalls) || y.legalBalls - x.legalBalls,
  )[0]!;

  const overs = new Map<number, { runs: number; bowlerId: string; bowlerName: string }>();
  for (const ball of balls) {
    if (ball.innings !== innings) continue;
    const over = overs.get(ball.over) ?? { runs: 0, bowlerId: ball.bowlerId, bowlerName: ball.bowlerName };
    over.runs += ball.runs;
    overs.set(ball.over, over);
  }
  if (overs.size === 0) throw new Error(`No balls given for innings ${innings}`);
  const [overNumber, over] = [...overs].sort(([a, x], [b, y]) => y.runs - x.runs || a - b)[0]!;

  return {
    innings,
    battingTeam: { id: team.id, name: team.name, shortName: team.shortName },
    score: scoreOf(inn),
    highlights: [
      { kind: 'batter', playerId: batter.id, name: batter.name, runs: batter.runs, balls: batter.balls, fours: batter.fours, sixes: batter.sixes },
      { kind: 'bowler', playerId: bowler.id, name: bowler.name, wickets: bowler.wickets, runs: bowler.runs, overs: oversText(bowler.legalBalls) },
      { kind: 'over', over: overNumber, runs: over.runs, bowlerId: over.bowlerId, bowlerName: over.bowlerName },
    ],
  };
}
