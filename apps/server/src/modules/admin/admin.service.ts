import type { AdminChatMessage, AdminOverview, AiUsage, ChatRetractedEvent } from '@krikbuzz/contracts';
import { currentInnings, scoreOf } from '@krikbuzz/cricket';
import { collections } from '@krikbuzz/store';
import { type Db, ObjectId } from 'mongodb';
import { notFound } from '../../common/http-error.ts';
import type { Broadcast } from '../chat/chat.service.ts';
import type { UserDoc } from '../users/user.model.ts';

const DAY_MS = 86_400_000;
/** Messages the admin chat view lists. */
export const ADMIN_CHAT_LIMIT = 100;

export interface AdminDeps {
  now: () => number;
  broadcast: Broadcast;
  ai: { provider: string; model: string } | null;
  askUsage: () => AiUsage;
  moderationUsage: () => AiUsage;
}

export type AdminService = ReturnType<typeof createAdminService>;

/** What the admin page reads and does. Every route using it is behind requireAdmin. */
export function createAdminService(db: Db, { now, broadcast, ai, askUsage, moderationUsage }: AdminDeps) {
  const { matches, balls, messages } = collections(db);
  const users = db.collection<UserDoc>('users');

  return {
    async overview(matchId: string): Promise<AdminOverview> {
      const time = now();
      const midnight = new Date(Math.floor(time / DAY_MS) * DAY_MS);
      const dayAgo = new Date(time - DAY_MS);
      const [match, lastBall, ballsToday, liveLinesToday, posted, awaitingRecheck, removed, fans, admins] =
        await Promise.all([
          matches.findOne({ _id: matchId }),
          balls.findOne({ matchId }, { sort: { seq: -1 }, projection: { createdAt: 1 } }),
          balls.countDocuments({ matchId, createdAt: { $gte: midnight } }),
          balls.countDocuments({ matchId, createdAt: { $gte: midnight }, commentarySource: 'live' }),
          messages.countDocuments({ matchId, createdAt: { $gte: dayAgo } }),
          messages.countDocuments({ matchId, check: 'pending' }),
          messages.countDocuments({ matchId, status: 'retracted', createdAt: { $gte: dayAgo } }),
          users.countDocuments({ role: 'fan' }),
          users.countDocuments({ role: 'admin' }),
        ]);
      const innings = match?.state ? currentInnings(match.state) : null;
      return {
        serverTime: new Date(time).toISOString(),
        match: match && {
          id: match._id,
          loop: match.loop,
          lastSeq: match.lastSeq,
          innings: match.state?.innings.length ?? 0,
          score: innings ? scoreOf(innings) : null,
          complete: !!match.state?.complete,
          lastBallAt: lastBall?.createdAt.toISOString() ?? null,
        },
        ai: {
          provider: ai?.provider ?? null,
          model: ai?.model ?? null,
          ask: askUsage(),
          moderation: moderationUsage(),
          ballsToday,
          liveLinesToday,
        },
        chat: { posted, awaitingRecheck, removed },
        users: { fans, admins },
      };
    },

    async chat(matchId: string): Promise<AdminChatMessage[]> {
      if (!(await matches.findOne({ _id: matchId }, { projection: { _id: 1 } }))) {
        throw notFound('MATCH_NOT_FOUND', 'There is no such match.');
      }
      const found = await messages.find({ matchId }, { sort: { _id: -1 }, limit: ADMIN_CHAT_LIMIT }).toArray();
      return found.map((m) => ({
        id: m._id.toHexString(),
        matchId: m.matchId,
        userId: m.userId.toHexString(),
        name: m.name,
        text: m.text,
        createdAt: m.createdAt.toISOString(),
        status: m.status,
        awaitingRecheck: m.check === 'pending',
      }));
    },

    /** Removes a message for everyone, as a flagged recheck does. Removing it twice changes nothing. */
    async retract(id: string): Promise<{ id: string; removed: boolean }> {
      const notThere = () => notFound('MESSAGE_NOT_FOUND', 'There is no such message.');
      if (!ObjectId.isValid(id) || id.length !== 24) throw notThere();
      const _id = new ObjectId(id);
      const doc = await messages.findOneAndUpdate(
        { _id, status: 'visible' },
        { $set: { status: 'retracted' }, $unset: { check: '', checkAttempts: '' } },
      );
      if (!doc) {
        if (!(await messages.findOne({ _id }, { projection: { _id: 1 } }))) throw notThere();
        return { id, removed: false };
      }
      const event: ChatRetractedEvent = { type: 'chat_retracted', matchId: doc.matchId, id };
      broadcast(doc.matchId, JSON.stringify(event));
      return { id, removed: true };
    },
  };
}
