// Shared by the engine's tests. Not exported from the package.
import { applyBall, currentInnings, newMatch } from './engine.ts';
import { DEMO_TEAMS } from './teams.ts';
import type { Delivery, MatchState } from './types.ts';

/** Loop 1, so DEMO_TEAMS[0] bats first. */
export const start = (): MatchState => newMatch(DEMO_TEAMS, 1);

/** The first bowler who may bowl the next over: enough to finish any innings. */
function eligibleBowler(state: MatchState): string {
  const inn = currentInnings(state);
  if (inn.bowlerId) return inn.bowlerId;
  const team = state.teams.find((t) => t.id === inn.bowlingTeamId)!;
  return team.bowlerIds.find(
    (id) => id !== inn.lastOverBowlerId && (inn.bowlers.find((b) => b.id === id)?.legalBalls ?? 0) < 24,
  )!;
}

export function delivery(state: MatchState, d: Partial<Delivery> = {}): Delivery {
  return {
    bowlerId: eligibleBowler(state),
    extraType: null,
    batRuns: 0,
    extras: 0,
    shot: 'defence',
    zone: 'pitch',
    length: 'good',
    wicket: null,
    ...d,
  };
}

export const bowl = (state: MatchState, d: Partial<Delivery> = {}) => applyBall(state, delivery(state, d));

/** Bowls the same kind of ball n times. */
export function play(state: MatchState, n: number, d: Partial<Delivery> = {}): MatchState {
  for (let i = 0; i < n; i++) state = bowl(state, d).state;
  return state;
}

/** Bowls the striker out with every ball until the innings ends. */
export function allOut(state: MatchState): MatchState {
  const innings = currentInnings(state).number;
  while (!state.complete && currentInnings(state).number === innings) {
    state = bowl(state, { wicket: { kind: 'bowled', playerOutId: currentInnings(state).strikerId } }).state;
  }
  return state;
}
