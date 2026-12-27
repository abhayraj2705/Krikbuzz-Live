import type { ChatEvent, ChatRetractedEvent, CheerEvent } from './chat.ts';
import type { SummaryEvent } from './summary.ts';
import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const SignupBody = z.object({
  email,
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(50),
});

export const LoginBody = z.object({
  email,
  password: z.string().min(1).max(128),
});

export type Role = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface AuthReply {
  token: string;
  user: PublicUser;
}

export interface ErrorReply {
  error: { code: string; message: string };
}

// ---- Matches. The server's replies are checked against these types, and the web app reads them.

export interface Score {
  runs: number;
  wickets: number;
  /** Legal balls only. */
  legalBalls: number;
  /** Such as "14.4". */
  overs: string;
  runRate: number;
  target: number | null;
}

export interface OverKey {
  loop: number;
  innings: number;
  /** Counted from 1: over 1 is balls 0.1 to 0.6. */
  over: number;
}

export interface MatchListItem {
  id: string;
  name: string;
  status: 'live';
  teams: { id: string; name: string; shortName: string }[];
  lastSeq: number;
  loop: number;
  innings: number;
  battingTeamId: string;
  score: Score;
  nextOver: OverKey;
  complete: boolean;
  result: { winnerTeamId: string | null; text: string } | null;
}

export interface MatchesReply {
  matches: MatchListItem[];
}

// ---- The ball feed. One ball is the same object in GET /balls and on the WebSocket.

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout';

export interface BallWicketInfo {
  kind: WicketKind;
  playerOutId: string;
  bowlerCredited: boolean;
  /** Null when the innings ends. */
  newBatterId: string | null;
  strikerAfterId: string | null;
}

export interface BallMessage {
  type: 'ball';
  matchId: string;
  /** Starts at 1 and never resets, even when a new match starts. */
  seq: number;
  loop: number;
  innings: number;
  over: number;
  /** The delivery's label, such as "14.4". */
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
  wicket: BallWicketInfo | null;
  overRuns: number;
  overComplete: boolean;
  inningsComplete: boolean;
  matchComplete: boolean;
  /** The score after this ball. */
  score: Score;
  commentary: string;
  commentarySource: 'template' | 'bank' | 'live';
  /** ISO time. */
  createdAt: string;
}

/** Sent instead of a replay the server cannot give. The client must move its last seq as the comment says. */
export type ResetMessage =
  /** The requested seq is older than the replay window: set last seq to oldestSeq - 1. */
  | { type: 'reset'; reason: 'expired'; oldestSeq: number }
  /** The requested seq is ahead of the server: set last seq to head. */
  | { type: 'reset'; reason: 'ahead'; head: number };

/**
 * A better line for a ball already sent: the live AI line that replaces its bank line. It arrives a second or
 * two after the ball, or never. Sent only to clients that already have the ball; others get the new text with it.
 */
export interface CommentaryMessage {
  type: 'commentary';
  matchId: string;
  ballSeq: number;
  text: string;
  source: 'live';
}

export type FeedMessage =
  | BallMessage
  | ResetMessage
  | CommentaryMessage
  | ChatEvent
  | ChatRetractedEvent
  | CheerEvent
  | SummaryEvent;

export interface BallsReply {
  balls: BallMessage[];
  oldestSeq: number;
  truncated?: true;
}
// ---- The scorecard: every innings in full, and who is at the crease.

export interface ScorecardBatter {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  /** Null while not out. */
  dismissal: { kind: WicketKind; bowlerName: string | null } | null;
}

export interface ScorecardBowler {
  id: string;
  name: string;
  /** Such as "3.2". */
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  wides: number;
  noballs: number;
}

/** What one over brought, for the graphs. The over in progress counts its balls so far. */
export interface OverStat {
  /** Counted from 1. */
  over: number;
  runs: number;
  wickets: number;
}

export interface ScorecardInnings {
  number: number;
  battingTeam: { id: string; name: string };
  bowlingTeamId: string;
  score: Score;
  extras: { wide: number; noball: number; bye: number; legbye: number; total: number };
  fours: number;
  sixes: number;
  batting: ScorecardBatter[];
  yetToBat: { id: string; name: string }[];
  bowling: ScorecardBowler[];
  /** Oldest first. Missing from a card saved on a device by an older version of the app. */
  overs?: OverStat[];
  fallOfWickets: { wicket: number; runs: number; playerId: string; overs: string; name: string }[];
}

export interface ScorecardReply {
  matchId: string;
  /** The card is true as of this ball. */
  lastSeq: number;
  loop: number;
  complete: boolean;
  result: { winnerTeamId: string | null; text: string } | null;
  teams: { id: string; name: string; shortName: string; players: { id: string; name: string }[]; bowlerIds: string[] }[];
  current: { innings: number; strikerId: string; nonStrikerId: string; bowlerId: string | null };
  innings: ScorecardInnings[];
}

export * from './predictions.ts';
export * from './ask.ts';
export * from './chat.ts';
export * from './admin.ts';
export * from './summary.ts';
export * from './push.ts';
