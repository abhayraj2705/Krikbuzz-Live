import { z } from 'zod';

/** Runs in an over, extras included. In this order: 6-10 neighbours both others. */
export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

export const EXACT_POINTS = 10;
export const NEIGHBOUR_POINTS = 3;

export function bucketOf(runs: number): Bucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/** 10 for the right bucket, 3 for the one next to it on either side, 0 otherwise. */
export function pointsFor(guess: Bucket, runs: number): number {
  const distance = Math.abs(BUCKETS.indexOf(guess) - BUCKETS.indexOf(bucketOf(runs)));
  if (distance === 0) return EXACT_POINTS;
  return distance === 1 ? NEIGHBOUR_POINTS : 0;
}

export const PredictionBody = z.object({
  innings: z.int().min(1).max(2),
  /** Counted from 1: over 1 is balls 0.1 to 0.6. */
  over: z.int().min(1).max(20),
  bucket: z.enum(BUCKETS),
  /** Needed only to predict over 1 of the next match before it starts. */
  loop: z.int().min(1).optional(),
});
export type PredictionBody = z.infer<typeof PredictionBody>;

export type PredictionStatus = 'pending' | 'accepted' | 'scored' | 'void';

export interface PredictionView {
  matchId: string;
  loop: number;
  innings: number;
  over: number;
  bucket: Bucket;
  status: Exclude<PredictionStatus, 'pending'>;
  /** Null until the over is scored. */
  points: number | null;
}

export interface PredictionReply {
  prediction: PredictionView;
}

export interface MyPredictionsReply {
  predictions: PredictionView[];
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  /** Overs predicted exactly. Breaks ties on points. */
  exact: number;
}

export interface LeaderboardReply {
  /** Which match this board is for. The finished match stays up until the new one's first over is scored. */
  loop: number;
  leaderboard: LeaderboardEntry[];
  /** The caller's own entry, when logged in and on the board. */
  me: LeaderboardEntry | null;
}
