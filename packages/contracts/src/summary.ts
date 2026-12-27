import type { Score } from './index.ts';

/** One highlight of a finished innings, with the figures the server took from the stored balls. */
export type SummaryHighlight =
  | { kind: 'batter'; playerId: string; name: string; runs: number; balls: number; fours: number; sixes: number }
  | { kind: 'bowler'; playerId: string; name: string; wickets: number; runs: number; overs: string }
  /** Team runs in the over, extras included. */
  | { kind: 'over'; over: number; runs: number; bowlerId: string; bowlerName: string };

/** The summary of one finished innings: three highlights, each with a line to show. */
export interface InningsSummary {
  matchId: string;
  loop: number;
  innings: 1 | 2;
  battingTeam: { id: string; name: string; shortName: string };
  /** The innings' final score. */
  score: Score;
  /** The top batter, the best bowler and the costliest over, in that order. */
  highlights: SummaryHighlight[];
  /** One line per highlight. Template lines state the figures plainly; AI lines reword them with the same figures. */
  lines: string[];
  /** ai when at least one line is the AI's. */
  source: 'ai' | 'template';
  /** ISO time. */
  createdAt: string;
}

/** GET /api/matches/:id/summaries: the newest first, at most the last two matches' innings. */
export interface SummariesReply {
  summaries: InningsSummary[];
}

/**
 * Sent on the WebSocket when an innings ends, and again if the AI's wording arrives a few seconds later.
 * The second replaces the first: they share matchId, loop and innings.
 */
export interface SummaryEvent {
  type: 'summary';
  summary: InningsSummary;
}
