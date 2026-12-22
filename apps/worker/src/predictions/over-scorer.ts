import { BUCKETS, pointsFor } from '@krikbuzz/contracts';
import { collections } from '@krikbuzz/store';
import type { Db } from 'mongodb';

/**
 * How long a finished over keeps being swept. A request that passed its check just before the over locked
 * can confirm after the over was scored; the next sweep scores it.
 */
export const RESCORE_MS = 60_000;

interface ScorerDeps {
  db: Db;
  matchId: string;
  now: () => number;
}

/**
 * Scores predictions once their over is bowled. Runs after each ball, outside the ball's transaction.
 * Everything is set, never incremented, so running it again changes nothing.
 */
export function createOverScorer({ db, matchId, now }: ScorerDeps) {
  const { overs, predictions } = collections(db);

  return {
    /** Scores every completed over, and rescores those that ended in the last minute. Returns how many it looked at. */
    async sweep(): Promise<number> {
      const recent = new Date(now() - RESCORE_MS);
      const due = await overs
        .find({
          matchId,
          $or: [{ status: 'completed' }, { status: { $in: ['scored', 'void'] }, endedAt: { $gte: recent } }],
        })
        .toArray();

      for (const over of due) {
        const key = { matchId, loop: over.loop, innings: over.innings, over: over.over };
        if (over.status === 'void') {
          // Never bowled: the predictions do not count either way.
          await predictions.updateMany({ ...key, status: 'accepted' }, { $set: { status: 'void', points: null } });
          continue;
        }
        const runs = over.runs ?? 0;
        for (const bucket of BUCKETS) {
          await predictions.updateMany(
            { ...key, status: 'accepted', bucket },
            { $set: { status: 'scored', points: pointsFor(bucket, runs) } },
          );
        }
        // Last, so a crash part-way leaves the over to be swept again.
        if (over.status === 'completed') await overs.updateOne({ _id: over._id, status: 'completed' }, { $set: { status: 'scored' } });
      }
      return due.length;
    },
  };
}
