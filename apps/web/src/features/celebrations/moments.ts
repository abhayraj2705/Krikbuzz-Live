import type { BallMessage, MatchListItem, WicketKind } from '@krikbuzz/contracts';

/** A ball worth celebrating on screen. Only one per ball: a match-winning six is a win. */
export type Moment =
  | { kind: 'six'; seq: number; batter: string; bowler: string }
  | { kind: 'four'; seq: number; batter: string; bowler: string }
  | { kind: 'wicket'; seq: number; batter: string; bowler: string; how: string }
  | { kind: 'win'; seq: number; winnerTeamId: string | null; headline: string };

const HOW: Record<WicketKind, string> = {
  bowled: 'Bowled',
  caught: 'Caught',
  lbw: 'LBW',
  stumped: 'Stumped',
  runout: 'Run out',
};

type Teams = MatchListItem['teams'];

/**
 * Who won, from the last ball and the match it belongs to. The ball does not name the winner, and the match
 * reply that does arrives a moment later, so the celebration works it out at once from the chase.
 */
export function winnerOf(ball: BallMessage, battingTeamId: string, teams: Teams): { winnerTeamId: string | null; headline: string } {
  const { runs, target } = ball.score;
  const name = (id: string) => teams.find((t) => t.id === id)?.name ?? 'They';
  if (target === null) return { winnerTeamId: null, headline: 'Match over' };
  if (runs >= target) return { winnerTeamId: battingTeamId, headline: `${name(battingTeamId)} win!` };
  if (runs === target - 1) return { winnerTeamId: null, headline: 'Match tied!' };
  const other = teams.find((t) => t.id !== battingTeamId)?.id;
  return other ? { winnerTeamId: other, headline: `${name(other)} win!` } : { winnerTeamId: null, headline: 'Match over' };
}

interface MomentContext {
  /** The batting side of the ball's innings, for the winner. */
  battingTeamId: string | null;
  teams: Teams;
  /** A player's name by id, for a non-striker run out. */
  nameOf: (id: string) => string | undefined;
}

export function momentOf(ball: BallMessage, context: MomentContext): Moment | null {
  const { seq } = ball;
  if (ball.matchComplete) {
    return context.battingTeamId
      ? { kind: 'win', seq, ...winnerOf(ball, context.battingTeamId, context.teams) }
      : { kind: 'win', seq, winnerTeamId: null, headline: 'Match over' };
  }
  const people = { batter: ball.strikerName, bowler: ball.bowlerName };
  if (ball.wicket) {
    const out = ball.wicket.playerOutId === ball.strikerId ? ball.strikerName : (context.nameOf(ball.wicket.playerOutId) ?? '');
    return { kind: 'wicket', seq, ...people, batter: out, how: HOW[ball.wicket.kind] };
  }
  if (ball.batRuns === 6) return { kind: 'six', seq, ...people };
  if (ball.batRuns === 4) return { kind: 'four', seq, ...people };
  return null;
}

/** How long each celebration stays on screen. */
export const MOMENT_MS: Record<Moment['kind'], number> = { six: 2600, four: 2200, wicket: 2600, win: 7000 };
