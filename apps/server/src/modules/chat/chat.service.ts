import type { Moderator } from '@krikbuzz/ai';
import type { ChatEvent, ChatMessage, ChatRetractedEvent, Cheer, CheerEvent } from '@krikbuzz/contracts';
import { collections, MESSAGE_TTL_MS, type MessageDoc } from '@krikbuzz/store';
import type { Db } from 'mongodb';
import { HttpError, notFound } from '../../common/http-error.ts';
import type { User } from '../users/user.model.ts';

/** Messages GET /chat returns: the newest, oldest first. */
export const CHAT_HISTORY = 50;
/** Rechecks a message gets before it is left as posted. */
export const MAX_CHECK_ATTEMPTS = 3;
/** Messages rechecked per sweep, one at a time, so a backlog cannot crowd out the AI calls fans are waiting on. */
const RECHECK_BATCH = 20;

/** Sends a WebSocket message to every fan of a match connected to this server. */
export type Broadcast = (matchId: string, json: string) => void;

const toMessage = (doc: MessageDoc): ChatMessage => ({
  id: doc._id.toHexString(),
  matchId: doc.matchId,
  userId: doc.userId.toHexString(),
  name: doc.name,
  text: doc.text,
  createdAt: doc.createdAt.toISOString(),
});

export type ChatService = ReturnType<typeof createChatService>;

interface ChatDeps {
  moderator: Moderator;
  now: () => number;
  broadcast: Broadcast;
}

/** Posts and lists one match's chat. A message is checked, then stored, then sent to everyone. */
export function createChatService(db: Db, { moderator, now, broadcast }: ChatDeps) {
  const { matches, messages } = collections(db);

  async function requireMatch(matchId: string) {
    const match = await matches.findOne({ _id: matchId }, { projection: { _id: 1 } });
    if (!match) throw notFound('MATCH_NOT_FOUND', 'There is no such match.');
  }

  return {
    async post(matchId: string, user: User, text: string): Promise<ChatMessage> {
      await requireMatch(matchId);
      const result = await moderator.check(text);
      if (result.verdict === 'block') {
        throw new HttpError(422, 'MESSAGE_BLOCKED', 'That message was not posted: keep the chat friendly.');
      }
      if (result.verdict === 'unchecked') {
        throw new HttpError(422, 'MESSAGE_UNCHECKED', 'That message could not be checked just now. Please rephrase it.');
      }
      const createdAt = new Date(now());
      const doc: Omit<MessageDoc, '_id'> = {
        matchId,
        userId: user._id,
        name: user.name,
        text,
        status: 'visible',
        ...(result.recheck ? { check: 'pending' as const } : {}),
        createdAt,
        expiresAt: new Date(createdAt.getTime() + MESSAGE_TTL_MS),
      };
      const { insertedId } = await messages.insertOne(doc as MessageDoc);
      const message = toMessage({ ...doc, _id: insertedId });
      const event: ChatEvent = { type: 'chat', message };
      broadcast(matchId, JSON.stringify(event));
      return message;
    },

    /** Sends a cheer to everyone watching. Nothing is stored. */
    async cheer(matchId: string, cheer: Cheer): Promise<void> {
      await requireMatch(matchId);
      const event: CheerEvent = { type: 'cheer', matchId, cheer };
      broadcast(matchId, JSON.stringify(event));
    },

    async list(matchId: string): Promise<ChatMessage[]> {
      await requireMatch(matchId);
      const newest = await messages
        .find({ matchId, status: 'visible' }, { sort: { _id: -1 }, limit: CHAT_HISTORY })
        .toArray();
      return newest.reverse().map(toMessage);
    },
  };
}

/**
 * Gives the AI a second look at messages it could not read in time. A flagged one is retracted and every
 * connected fan is told to remove it. A message is rechecked at most MAX_CHECK_ATTEMPTS times; after that it
 * stays up, since it already passed the word lists. The guarded updates make a second server's sweep harmless.
 */
export function createChatRechecker(db: Db, { moderator, broadcast, log = () => {} }: Omit<ChatDeps, 'now'> & { log?: (m: string) => void }) {
  const { messages } = collections(db);
  let running: Promise<void> | null = null;

  async function sweepOnce(): Promise<void> {
    const pending = await messages.find({ check: 'pending' }, { sort: { _id: 1 }, limit: RECHECK_BATCH }).toArray();
    for (const doc of pending) {
      const verdict = await moderator.recheck(doc.text);
      if (verdict === null) {
        const attempts = (doc.checkAttempts ?? 0) + 1;
        await messages.updateOne(
          { _id: doc._id, check: 'pending' },
          attempts >= MAX_CHECK_ATTEMPTS ? { $unset: { check: '', checkAttempts: '' } } : { $set: { checkAttempts: attempts } },
        );
        continue;
      }
      if (verdict === 'allow') {
        await messages.updateOne({ _id: doc._id, check: 'pending' }, { $unset: { check: '', checkAttempts: '' } });
        continue;
      }
      const { modifiedCount } = await messages.updateOne(
        { _id: doc._id, check: 'pending', status: 'visible' },
        { $set: { status: 'retracted' }, $unset: { check: '', checkAttempts: '' } },
      );
      if (modifiedCount === 1) {
        log(`Chat message ${doc._id.toHexString()} was retracted after a recheck`);
        const event: ChatRetractedEvent = { type: 'chat_retracted', matchId: doc.matchId, id: doc._id.toHexString() };
        broadcast(doc.matchId, JSON.stringify(event));
      }
    }
  }

  /** One pass over the pending messages. A call made while one runs waits for it instead of starting another. */
  function sweep(): Promise<void> {
    running ??= sweepOnce().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    sweep,

    /** Sweeps every intervalMs until stopped. Failures are logged and tried again next time. */
    start(intervalMs: number): () => void {
      if (!moderator.usesAi) return () => {};
      const timer = setInterval(() => {
        sweep().catch((error: unknown) => log(`Chat recheck failed: ${error instanceof Error ? error.message : String(error)}`));
      }, intervalMs);
      timer.unref();
      return () => clearInterval(timer);
    },
  };
}
