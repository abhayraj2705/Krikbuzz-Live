import { BALL_PROJECTION, collections } from '@krikbuzz/store';
import type { Db } from 'mongodb';
import type { RingEntry } from './ball-ring.ts';

export interface StoredWindow {
  /** First seq of the replay window. */
  oldestSeq: number;
  lastSeq: number;
  balls: RingEntry[];
}

/** Where the hub reads balls from. MongoDB in production, a fake in unit tests. */
export interface BallSource {
  /** Balls after `afterSeq` within the replay window, oldest first; null if the match has not started. */
  read(matchId: string, afterSeq: number): Promise<StoredWindow | null>;
}

/** Most balls read at once. A whole window is about 750. */
const READ_LIMIT = 2000;

export function mongoBallSource(db: Db): BallSource {
  const { matches, balls } = collections(db);
  return {
    async read(matchId, afterSeq) {
      const match = await matches.findOne({ _id: matchId }, { projection: { state: 0, teams: 0 } });
      if (!match || match.loop === 0) return null;
      const oldestSeq = match.loopStarts[0]?.seq ?? 1;
      const found = await balls
        .find(
          { matchId, seq: { $gt: Math.max(afterSeq, oldestSeq - 1), $lte: match.lastSeq } },
          { sort: { seq: 1 }, limit: READ_LIMIT, projection: BALL_PROJECTION },
        )
        .toArray();
      return {
        oldestSeq,
        lastSeq: match.lastSeq,
        balls: found.map((ball) => ({ seq: ball.seq, json: JSON.stringify(ball) })),
      };
    },
  };
}
