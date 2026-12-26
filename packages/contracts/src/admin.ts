import type { ChatMessage } from './chat.ts';
import type { Score } from './index.ts';

/** AI calls made today (UTC) against the daily cap. */
export interface AiUsage {
  used: number;
  cap: number;
}

/** GET /api/admin/overview: what an admin checks first. */
export interface AdminOverview {
  /** When this was worked out. ISO time. */
  serverTime: string;
  match: {
    id: string;
    loop: number;
    lastSeq: number;
    innings: number;
    score: Score | null;
    complete: boolean;
    /** When the newest ball was stored. ISO time, or null before the first. */
    lastBallAt: string | null;
  } | null;
  ai: {
    /** Null when the server has no AI key. */
    provider: string | null;
    model: string | null;
    ask: AiUsage;
    moderation: AiUsage;
    /** Balls stored today (UTC), and how many of them carry a live AI line rather than a bank line. */
    ballsToday: number;
    liveLinesToday: number;
  };
  chat: {
    /** Messages posted in the last 24 hours. */
    posted: number;
    /** Posted while the AI was slow, and still waiting for its recheck. */
    awaitingRecheck: number;
    /** Removed in the last 24 hours, by the recheck or an admin. */
    removed: number;
  };
  users: { fans: number; admins: number };
}

export interface AdminChatMessage extends ChatMessage {
  status: 'visible' | 'retracted';
  /** Posted while the AI was slow; the recheck has not read it yet. */
  awaitingRecheck: boolean;
}

/** GET /api/admin/matches/:id/chat: the newest messages, removed ones included, newest first. */
export interface AdminChatReply {
  messages: AdminChatMessage[];
}

/** POST /api/admin/chat/:messageId/retract. `removed` is false when it was already removed. */
export interface RetractReply {
  id: string;
  removed: boolean;
}

/** POST /api/matches/:id/simulate. */
export interface SimulateReply {
  matchId: string;
  status: string;
}
