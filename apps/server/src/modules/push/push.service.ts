import type { PushSubscribeBody, PushSubscribeReply } from '@krikbuzz/contracts';
import { collections } from '@krikbuzz/store';
import type { Db, ObjectId } from 'mongodb';
import { HttpError, notFound } from '../../common/http-error.ts';

/** Browsers one fan may have subscribed to one match at once: a phone, a laptop and a few to spare. */
export const MAX_SUBSCRIPTIONS_PER_FAN = 5;
/** A backstop on top of "until the match ends": a match takes about 11 minutes. */
const LONGEST_MATCH_MS = 30 * 60_000;

export type PushService = ReturnType<typeof createPushService>;

export function createPushService(db: Db, { now }: { now: () => number }) {
  const { matches, pushSubscriptions } = collections(db);

  return {
    /**
     * Turns on wicket alerts for the match being played, or, if it has just ended, for the next one. Subscribing
     * the same browser again moves it to the current match.
     */
    async subscribe(matchId: string, userId: ObjectId, { subscription }: PushSubscribeBody): Promise<PushSubscribeReply> {
      const match = await matches.findOne({ _id: matchId }, { projection: { loop: 1, 'state.complete': 1 } });
      if (!match?.state) throw notFound('MATCH_NOT_FOUND', 'There is no such match.');
      const loop = match.state.complete ? match.loop + 1 : match.loop;
      const existing = await pushSubscriptions.findOne({ matchId, endpoint: subscription.endpoint }, { projection: { userId: 1 } });
      if (!existing && (await pushSubscriptions.countDocuments({ userId, matchId })) >= MAX_SUBSCRIPTIONS_PER_FAN) {
        throw new HttpError(429, 'TOO_MANY_SUBSCRIPTIONS', `Wicket alerts are on in ${MAX_SUBSCRIPTIONS_PER_FAN} browsers already. Turn one off first.`);
      }
      const expiresAt = new Date(now() + LONGEST_MATCH_MS);
      await pushSubscriptions.updateOne(
        { matchId, endpoint: subscription.endpoint },
        {
          $set: { userId, loop, keys: subscription.keys, expiresAt },
          $setOnInsert: { lastWicketSeq: 0, createdAt: new Date(now()) },
        },
        { upsert: true },
      );
      return { matchId, loop, expiresAt: expiresAt.toISOString() };
    },

    /** Turns alerts off for that browser. Only its fan can: an endpoint alone is not enough. */
    async unsubscribe(matchId: string, userId: ObjectId, endpoint: string): Promise<void> {
      await pushSubscriptions.deleteOne({ matchId, endpoint, userId });
    },
  };
}
