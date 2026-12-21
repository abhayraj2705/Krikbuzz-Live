import { currentInnings, oversText, scoreOf, teamById } from './engine.ts';
import { BALLS_PER_OVER, OVERS } from './rules.ts';
import type { MatchState } from './types.ts';

export interface OverKey {
  loop: number;
  innings: number;
  over: number;
}

/**
 * The over fans should predict. It skips the over in progress, or about to start,
 * because that one locks just before its first ball.
 */
export function nextOver(state: MatchState): OverKey {
  const nextLoop = { loop: state.loop + 1, innings: 1, over: 1 };
  if (state.complete) return nextLoop;
  const inn = currentInnings(state);
  const candidate = Math.floor(inn.legalBalls / BALLS_PER_OVER) + 2;
  if (candidate <= OVERS) return { loop: state.loop, innings: inn.number, over: candidate };
  return inn.number === 1 ? { loop: state.loop, innings: 2, over: 1 } : nextLoop;
}

export function matchSummary(state: MatchState) {
  const inn = currentInnings(state);
  return {
    loop: state.loop,
    innings: inn.number,
    battingTeamId: inn.battingTeamId,
    score: scoreOf(inn),
    nextOver: nextOver(state),
    complete: state.complete,
    result: state.result,
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function scorecard(state: MatchState) {
  const inn = currentInnings(state);
  return {
    loop: state.loop,
    complete: state.complete,
    result: state.result,
    teams: state.teams,
    current: {
      innings: inn.number,
      strikerId: inn.strikerId,
      nonStrikerId: inn.nonStrikerId,
      bowlerId: inn.bowlerId ?? inn.lastOverBowlerId,
    },
    innings: state.innings.map((i) => {
      const batting = teamById(state, i.battingTeamId);
      const bowlerName = (id: string | null) => i.bowlers.find((b) => b.id === id)?.name ?? null;
      return {
        number: i.number,
        battingTeam: { id: batting.id, name: batting.name },
        bowlingTeamId: i.bowlingTeamId,
        score: scoreOf(i),
        extras: { ...i.extras, total: i.extras.wide + i.extras.noball + i.extras.bye + i.extras.legbye },
        fours: i.fours,
        sixes: i.sixes,
        batting: i.batters.map((b) => ({
          id: b.id,
          name: b.name,
          runs: b.runs,
          balls: b.balls,
          fours: b.fours,
          sixes: b.sixes,
          strikeRate: b.balls === 0 ? 0 : round1((b.runs * 100) / b.balls),
          dismissal: b.out && { kind: b.out.kind, bowlerName: bowlerName(b.out.bowlerId) },
        })),
        yetToBat: batting.players.filter((p) => !i.batters.some((b) => b.id === p.id)),
        bowling: i.bowlers.map((b) => ({
          id: b.id,
          name: b.name,
          overs: oversText(b.legalBalls),
          maidens: b.maidens,
          runs: b.runs,
          wickets: b.wickets,
          economy: b.legalBalls === 0 ? 0 : round1((b.runs * BALLS_PER_OVER) / b.legalBalls),
          wides: b.wides,
          noballs: b.noballs,
        })),
        fallOfWickets: i.fallOfWickets.map((f) => ({
          ...f,
          name: i.batters.find((b) => b.id === f.playerId)!.name,
        })),
      };
    }),
  };
}
