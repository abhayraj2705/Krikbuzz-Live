import type { Commentator } from '@krikbuzz/ai';
import type { Team } from '@krikbuzz/cricket';
import type { CommentaryMessage } from '@krikbuzz/contracts';
import { type Ball, collections } from '@krikbuzz/store';
import type { Db } from 'mongodb';

export interface LiveCommentaryDeps {
  db: Db;
  commentator: Commentator;
  /** Announces the new line to the hubs. Must not throw or block. */
  publish: (message: CommentaryMessage) => void;
  log: (message: string, error?: unknown) => void;
}

/**
 * Swaps a stored ball's bank line for a live AI line when one arrives in time and passes the checks.
 * Runs beside the tick loop, never in it: the ball is already stored and sent with its bank line, so a
 * slow, failed or rejected call changes nothing.
 */
export function createLiveCommentary(deps: LiveCommentaryDeps) {
  const { balls } = collections(deps.db);

  async function run(ball: Ball, teams: readonly [Team, Team]): Promise<void> {
    const roster = teams.flatMap((t) => t.players);
    const nonStriker = roster.find((p) => p.id === ball.nonStrikerId)?.name ?? '';
    const text = await deps.commentator.line(ball, {
      involved: [ball.strikerName, nonStriker, ball.bowlerName].filter(Boolean),
      roster: roster.map((p) => p.name),
      nonStriker,
    });
    if (!text) return;
    // Guarded by loop, so a line for a ball of an old loop cannot land on a new ball with the same seq.
    const updated = await balls.updateOne(
      { matchId: ball.matchId, seq: ball.seq, loop: ball.loop, commentarySource: { $ne: 'live' } },
      { $set: { commentary: text, commentarySource: 'live' } },
    );
    if (updated.matchedCount === 0) return;
    deps.publish({ type: 'commentary', matchId: ball.matchId, ballSeq: ball.seq, text, source: 'live' });
  }

  return {
    /** Starts the work and returns at once. The promise is for tests; it never rejects. */
    start(ball: Ball, teams: readonly [Team, Team]): Promise<void> {
      return run(ball, teams).catch((error: unknown) => deps.log(`Live line for ball ${ball.seq} not stored`, error));
    },
  };
}
