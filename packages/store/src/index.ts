import type { BallFacts, InningsHighlights, MatchState, Team } from '@krikbuzz/cricket';
import type { Bucket, InningsSummary, PredictionStatus } from '@krikbuzz/contracts';
import { type Db, MongoClient, type ObjectId } from 'mongodb';

const DAY_MS = 86_400_000;
export const BALL_TTL_MS = 14 * DAY_MS;
export const OVER_TTL_MS = 7 * DAY_MS;
export const PREDICTION_TTL_MS = 7 * DAY_MS;
export const MESSAGE_TTL_MS = DAY_MS;
export const SUMMARY_TTL_MS = 7 * DAY_MS;
/** Loops kept in the replay window: the current one and the two before it. */
export const RETAIN_LOOPS = 3;

export interface LoopStart {
  loop: number;
  /** seq of the loop's first ball. */
  seq: number;
}

export interface MatchDoc {
  _id: string;
  teams: [Team, Team];
  status: 'live';
  loop: number;
  /** seq of the newest ball. Never resets. */
  lastSeq: number;
  /** The last RETAIN_LOOPS loops, oldest first. The first entry starts the replay window. */
  loopStarts: LoopStart[];
  /** A cache of the current loop's balls replayed. Null before the first loop starts. */
  state: MatchState | null;
  stateVersion: number;
  createdAt: Date;
}

export type CommentarySource = 'template' | 'bank' | 'live';

export interface Ball extends BallFacts {
  type: 'ball';
  matchId: string;
  seq: number;
  loop: number;
  commentary: string;
  commentarySource: CommentarySource;
  createdAt: Date;
}

export interface BallDoc extends Ball {
  expiresAt: Date;
}

export type OverStatus = 'open' | 'locked' | 'completed' | 'scored' | 'void';

export interface OverKey {
  matchId: string;
  loop: number;
  innings: number;
  over: number;
}

export interface OverDoc extends OverKey {
  status: OverStatus;
  /** Team runs in the over, extras included. Set when it completes. */
  runs: number | null;
  lockedAt: Date | null;
  endedAt: Date | null;
  expiresAt: Date;
}

/** One fan's guess for one over. pending -> accepted -> scored | void. Only accepted rows are ever scored. */
export interface PredictionDoc extends OverKey {
  _id: ObjectId;
  userId: ObjectId;
  /** The fan's name when they predicted, for the leaderboard. */
  name: string;
  bucket: Bucket;
  status: PredictionStatus;
  /** Set directly when scored, never incremented, so scoring twice changes nothing. */
  points: number | null;
  createdAt: Date;
  expiresAt: Date;
}

/** A chat message. Posted visible; retracted if a later check flags it. */
export interface MessageDoc {
  _id: ObjectId;
  matchId: string;
  userId: ObjectId;
  /** The fan's name when they sent it. */
  name: string;
  text: string;
  status: 'visible' | 'retracted';
  /** Set while the AI still has to read it, because it could not in time. Removed once read. */
  check?: 'pending';
  /** Rechecks that got no answer. */
  checkAttempts?: number;
  createdAt: Date;
  expiresAt: Date;
}

/** The summary of a finished innings. One per innings: the _id is matchId:loop:innings. */
export interface SummaryDoc extends InningsHighlights {
  _id: string;
  matchId: string;
  loop: number;
  lines: string[];
  source: 'ai' | 'template';
  createdAt: Date;
  expiresAt: Date;
}

/**
 * A browser that wants wicket alerts for one match: one loop, so an endless match never becomes spam. The
 * worker claims each wicket by moving lastWicketSeq before sending, so a wicket is pushed at most once.
 */
export interface PushSubscriptionDoc {
  _id: ObjectId;
  userId: ObjectId;
  matchId: string;
  loop: number;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  /** seq of the last wicket pushed to it. */
  lastWicketSeq: number;
  createdAt: Date;
  /** A backstop: alerts stop when the loop ends, or at this time at the latest. */
  expiresAt: Date;
}

export const summaryId = (matchId: string, loop: number, innings: number) => `${matchId}:${loop}:${innings}`;

/** A stored summary as the API and the WebSocket send it. */
export const summaryReply = (doc: SummaryDoc): InningsSummary => ({
  matchId: doc.matchId,
  loop: doc.loop,
  innings: doc.innings,
  battingTeam: doc.battingTeam,
  score: doc.score,
  highlights: doc.highlights,
  lines: doc.lines,
  source: doc.source,
  createdAt: doc.createdAt.toISOString(),
});

export const collections = (db: Db) => ({
  matches: db.collection<MatchDoc>('matches'),
  balls: db.collection<BallDoc>('balls'),
  overs: db.collection<OverDoc>('overs'),
  predictions: db.collection<PredictionDoc>('predictions'),
  messages: db.collection<MessageDoc>('messages'),
  summaries: db.collection<SummaryDoc>('summaries'),
  pushSubscriptions: db.collection<PushSubscriptionDoc>('push_subscriptions'),
});

/** Fields stored for housekeeping that the API never returns. */
export const BALL_PROJECTION = { _id: 0, expiresAt: 0 } as const;

export async function ensureIndexes(db: Db): Promise<void> {
  const { balls, overs, predictions, messages, summaries, pushSubscriptions } = collections(db);
  await Promise.all([
    balls.createIndex({ matchId: 1, seq: 1 }, { unique: true }),
    balls.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    overs.createIndex({ matchId: 1, loop: 1, innings: 1, over: 1 }, { unique: true }),
    overs.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // The scorer looks for overs to score after every ball.
    overs.createIndex({ matchId: 1, status: 1, endedAt: 1 }),
    // One prediction per fan per over: the database decides, so parallel requests cannot make two.
    predictions.createIndex({ matchId: 1, loop: 1, innings: 1, over: 1, userId: 1 }, { unique: true }),
    predictions.createIndex({ matchId: 1, loop: 1, userId: 1 }),
    predictions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // The newest messages of a match.
    messages.createIndex({ matchId: 1, _id: -1 }),
    // Only messages still to recheck have the field, so the index stays tiny.
    messages.createIndex({ check: 1, _id: 1 }, { sparse: true }),
    messages.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // A match's newest summaries.
    summaries.createIndex({ matchId: 1, loop: -1, innings: -1 }),
    summaries.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // One subscription per browser per match; the worker finds a wicket's subscribers by match and loop.
    pushSubscriptions.createIndex({ matchId: 1, endpoint: 1 }, { unique: true }),
    pushSubscriptions.createIndex({ matchId: 1, loop: 1 }),
    pushSubscriptions.createIndex({ userId: 1, matchId: 1 }),
    pushSubscriptions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
}

export interface Store {
  client: MongoClient;
  db: Db;
  close: () => Promise<void>;
}

export async function connect(url: string, name: string): Promise<Store> {
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 10_000 });
  try {
    await client.connect();
    const db = client.db(name);
    await ensureIndexes(db);
    return { client, db, close: () => client.close() };
  } catch (error) {
    await client.close();
    throw error;
  }
}
