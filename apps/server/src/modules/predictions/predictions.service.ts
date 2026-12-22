import { nextOver } from '@krikbuzz/cricket';
import type { PredictionBody, PredictionView } from '@krikbuzz/contracts';
import { collections, type OverKey, PREDICTION_TTL_MS, type PredictionDoc } from '@krikbuzz/store';
import { type Db, MongoServerError, ObjectId } from 'mongodb';
import { HttpError, notFound } from '../../common/http-error.ts';

/** any: any over not yet started, as the API is tested. next: only the over the UI offers. */
export type PredictionWindow = 'any' | 'next';

/** Where a test can hold a request, to show it is safe on either side of the over locking. */
export type PausePoint = 'inserted' | 'checked';

/** A pending row this old belongs to a request that crashed, not one still running. */
const STALE_PENDING_MS = 5000;

interface PredictionDeps {
  now: () => number;
  window?: PredictionWindow;
  pause?: (point: PausePoint) => Promise<void>;
}

export type PredictionService = ReturnType<typeof createPredictionService>;

const toView = (p: PredictionDoc): PredictionView => ({
  matchId: p.matchId,
  loop: p.loop,
  innings: p.innings,
  over: p.over,
  bucket: p.bucket,
  status: p.status === 'pending' ? 'accepted' : p.status,
  points: p.points,
});

const overLocked = () => new HttpError(409, 'OVER_LOCKED', 'Predictions for this over are closed.');
const isDuplicate = (error: unknown) => error instanceof MongoServerError && error.code === 11000;

export function createPredictionService(db: Db, { now, window = 'any', pause }: PredictionDeps) {
  const { matches, overs, predictions } = collections(db);

  async function findMatch(matchId: string) {
    const match = await matches.findOne({ _id: matchId }, { projection: { loop: 1, state: 1 } });
    if (!match?.state) throw notFound('MATCH_NOT_FOUND', 'There is no such match.');
    return { loop: match.loop, state: match.state };
  }

  return {
    /**
     * Insert first, then check the over is still open, then accept. The worker locks an over before
     * bowling its first ball, so every accepted prediction existed before that ball. No transaction is
     * needed, and fans never contend on one document.
     */
    async predict(matchId: string, user: { _id: ObjectId; name: string }, body: PredictionBody): Promise<PredictionView> {
      const match = await findMatch(matchId);
      // Without an explicit loop, a started over is refused: it is never moved to the next match.
      const key: OverKey = { matchId, loop: body.loop ?? match.loop, innings: body.innings, over: body.over };
      if (window === 'next') {
        const next = nextOver(match.state);
        if (next.loop !== key.loop || next.innings !== key.innings || next.over !== key.over) throw overLocked();
      }

      for (let attempt = 0; ; attempt++) {
        const createdAt = new Date(now());
        const row: PredictionDoc = {
          _id: new ObjectId(),
          ...key,
          userId: user._id,
          name: user.name,
          bucket: body.bucket,
          status: 'pending',
          points: null,
          createdAt,
          expiresAt: new Date(createdAt.getTime() + PREDICTION_TTL_MS),
        };
        try {
          await predictions.insertOne(row);
        } catch (error) {
          if (!isDuplicate(error)) throw error;
          const existing = await predictions.findOne({ ...key, userId: user._id });
          const crashed = existing?.status === 'pending' && existing.createdAt.getTime() < now() - STALE_PENDING_MS;
          if (attempt === 0 && crashed) {
            await predictions.deleteOne({ _id: existing._id, status: 'pending' });
            continue;
          }
          throw new HttpError(409, 'ALREADY_PREDICTED', 'You have already predicted this over.');
        }

        await pause?.('inserted');
        const over = await overs.findOne(key, { projection: { status: 1 } });
        if (over?.status !== 'open') {
          await predictions.deleteOne({ _id: row._id }); // by its own id, never a later retry's row
          throw overLocked();
        }
        await pause?.('checked');

        const accepted = await predictions.updateOne({ _id: row._id, status: 'pending' }, { $set: { status: 'accepted' } });
        if (accepted.matchedCount === 0) {
          throw new HttpError(503, 'TRY_AGAIN', 'Your prediction was not saved. Please try again.');
        }
        return toView({ ...row, status: 'accepted' });
      }
    },

    /** The caller's predictions for the current match and the next one, newest first. */
    async mine(matchId: string, userId: ObjectId): Promise<PredictionView[]> {
      const match = await findMatch(matchId);
      const rows = await predictions
        .find(
          { matchId, loop: { $gte: match.loop - 1 }, userId, status: { $ne: 'pending' } },
          { sort: { loop: -1, innings: -1, over: -1 }, limit: 100 },
        )
        .toArray();
      return rows.map(toView);
    },
  };
}
