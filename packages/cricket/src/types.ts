export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout';

export interface Player {
  id: string;
  name: string;
}

export interface Team {
  id: string;
  name: string;
  shortName: string;
  /** Eleven players, in batting order. */
  players: Player[];
  bowlerIds: string[];
}

/** What the simulator decides. Everything else about a ball follows from it. */
export interface Delivery {
  bowlerId: string;
  extraType: ExtraType | null;
  /** Runs credited to the batter. */
  batRuns: number;
  /** All extra runs, including the one-run penalty for a wide or no-ball. */
  extras: number;
  shot: string;
  zone: string;
  length: string;
  wicket: {
    kind: WicketKind;
    playerOutId: string;
    /** Run outs only: which of the two batters now in faces next. */
    strikerAfterId?: string | null;
  } | null;
}

export interface BatterCard {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: { kind: WicketKind; bowlerId: string | null } | null;
}

export interface BowlerCard {
  id: string;
  name: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  wides: number;
  noballs: number;
}

export interface Extras {
  wide: number;
  noball: number;
  bye: number;
  legbye: number;
}

export interface FallOfWicket {
  wicket: number;
  runs: number;
  playerId: string;
  overs: string;
}

export interface InningsState {
  number: 1 | 2;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: Extras;
  fours: number;
  sixes: number;
  strikerId: string;
  nonStrikerId: string;
  /** Bowler of the over in progress; null between overs. */
  bowlerId: string | null;
  lastOverBowlerId: string | null;
  /** Deliveries so far in the current over, wides and no-balls included. */
  overDeliveries: number;
  overRuns: number;
  /** Runs charged to the bowler this over, for maidens. */
  overConceded: number;
  /** In the order they came in. */
  batters: BatterCard[];
  bowlers: BowlerCard[];
  fallOfWickets: FallOfWicket[];
  target: number | null;
  complete: boolean;
}

export interface MatchResult {
  winnerTeamId: string | null;
  text: string;
}

export interface MatchState {
  version: number;
  loop: number;
  /** teams[0] bats first in this loop. */
  teams: [Team, Team];
  innings: InningsState[];
  complete: boolean;
  result: MatchResult | null;
}

export interface Score {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
}

export interface BallWicket {
  kind: WicketKind;
  playerOutId: string;
  bowlerCredited: boolean;
  newBatterId: string | null;
  strikerAfterId: string | null;
}

/** Everything about a ball except where it is stored: seq, matchId, loop, commentary and time. */
export interface BallFacts {
  innings: number;
  /** Counted from 1: over 1 is balls 0.1 to 0.6. */
  over: number;
  overText: string;
  legal: boolean;
  strikerId: string;
  strikerName: string;
  nonStrikerId: string;
  bowlerId: string;
  bowlerName: string;
  runs: number;
  batRuns: number;
  extras: number;
  extraType: ExtraType | null;
  shot: string;
  zone: string;
  length: string;
  wicket: BallWicket | null;
  /** Team runs in this over so far, extras included. */
  overRuns: number;
  overComplete: boolean;
  inningsComplete: boolean;
  matchComplete: boolean;
  score: Score;
}
