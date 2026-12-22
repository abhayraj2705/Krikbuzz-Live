import { EXACT_POINTS, type LeaderboardEntry, type LeaderboardReply } from '@krikbuzz/contracts';
import { collections } from '@krikbuzz/store';
import type { Db, ObjectId } from 'mongodb';
import { notFound } from '../../common/http-error.ts';

const CACHE_MS = 2000;
/** The board shows this many; `me` is found among all of them. */
const TOP = 50;

export type LeaderboardService = ReturnType<typeof createLeaderboardService>;

interface Totals {
  _id: ObjectId;
  name: string;
  points: number;
  exact: number;
}

export function createLeaderboardService(db: Db, { now }: { now: () => number }) {
  const { matches, overs, predictions } = collections(db);
  const cache = new Map<string, { at: number; entries: LeaderboardEntry[] }>();

  /** The finished match stays up until the new one scores its first over, so the final over's points don't vanish. */
  async function defaultLoop(matchId: string, loop: number): Promise<number> {
    if (loop <= 1) return loop;
    const started = await overs.findOne({ matchId, loop, status: 'scored' }, { projection: { _id: 1 } });
    return started ? loop : loop - 1;
  }

  async function compute(matchId: string, loop: number): Promise<LeaderboardEntry[]> {
    const totals = await predictions
      .aggregate<Totals>([
        // Accepted rows too, so a fan appears on zero as soon as they predict.
        { $match: { matchId, loop, status: { $in: ['accepted', 'scored'] } } },
        { $sort: { createdAt: 1 } },
        {
          $group: {
            _id: '$userId',
            name: { $last: '$name' },
            points: { $sum: { $ifNull: ['$points', 0] } },
            exact: { $sum: { $cond: [{ $eq: ['$points', EXACT_POINTS] }, 1, 0] } },
          },
        },
        { $sort: { points: -1, exact: -1, _id: 1 } },
      ])
      .toArray();

    let previous: Totals | undefined;
    let rank = 0;
    return totals.map((t, i) => {
      // Equal points and exact hits share a rank: 1, 1, 3.
      if (!previous || previous.points !== t.points || previous.exact !== t.exact) rank = i + 1;
      previous = t;
      return { rank, userId: t._id.toHexString(), name: t.name, points: t.points, exact: t.exact };
    });
  }

  return {
    async get(matchId: string, { loop, userId }: { loop?: number; userId?: string }): Promise<LeaderboardReply> {
      const match = await matches.findOne({ _id: matchId }, { projection: { loop: 1, state: 1 } });
      if (!match?.state) throw notFound('MATCH_NOT_FOUND', 'There is no such match.');
      const shown = loop ?? (await defaultLoop(matchId, match.loop));

      const cacheKey = `${matchId}:${shown}`;
      let cached = cache.get(cacheKey);
      if (!cached || now() - cached.at >= CACHE_MS) {
        cached = { at: now(), entries: await compute(matchId, shown) };
        cache.set(cacheKey, cached);
        for (const [key, value] of cache) if (now() - value.at >= CACHE_MS) cache.delete(key);
      }
      const me = userId ? (cached.entries.find((e) => e.userId === userId) ?? null) : null;
      return { loop: shown, leaderboard: cached.entries.slice(0, TOP), me };
    },
  };
}
