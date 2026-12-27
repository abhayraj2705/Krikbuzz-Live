import type { Team } from '@krikbuzz/cricket';
import type { WicketPushMessage } from '@krikbuzz/contracts';
import { type Ball, collections } from '@krikbuzz/store';
import type { Db } from 'mongodb';
import type { PushResult, PushSubscriptionInfo } from './web-push.ts';

export interface WicketPushDeps {
  db: Db;
  send: (subscription: PushSubscriptionInfo, message: object) => Promise<PushResult>;
  now: () => number;
  log: (message: string, error?: unknown) => void;
  /** Pushes in flight at once, so a popular match cannot open thousands of connections together. */
  concurrency?: number;
}

const HOW: Record<NonNullable<Ball['wicket']>['kind'], string> = {
  bowled: 'bowled by',
  caught: 'caught off',
  lbw: 'lbw to',
  stumped: 'stumped off',
  runout: 'run out',
};

/** The alert for a wicket, from the stored ball alone: "Wicket! MUM 120/4", "V. Menon caught off K. Iqbal (14.2 overs)". */
export function wicketMessage(ball: Ball, teams: readonly [Team, Team]): WicketPushMessage {
  const wicket = ball.wicket!;
  const players = teams.flatMap((t) => t.players);
  const out = players.find((p) => p.id === wicket.playerOutId)?.name ?? 'A batter';
  const side = teams.find((t) => t.players.some((p) => p.id === ball.strikerId))?.shortName ?? '';
  const how = wicket.kind === 'runout' ? `${out} run out` : `${out} ${HOW[wicket.kind]} ${ball.bowlerName}`;
  return {
    title: `Wicket! ${side} ${ball.score.runs}/${ball.score.wickets}`.replace('  ', ' '),
    body: `${how} (${ball.score.overs} overs)`,
    tag: `wicket-${ball.matchId}`,
    url: `/match/${ball.matchId}`,
  };
}

/**
 * Wicket alerts (phase 12). After a wicket is stored, each browser subscribed to that match gets one push.
 * A subscription is for one match (loop), so alerts stop when it ends. Each push is claimed first, by moving
 * the subscription's lastWicketSeq with a guarded update, so a retry or a second worker never sends it twice.
 */
export function createWicketPush({ db, send, now, log, concurrency = 20 }: WicketPushDeps) {
  const { pushSubscriptions } = collections(db);

  /** Pushes a wicket. Resolves to how many were sent; a ball that is not a wicket sends none. */
  async function notify(ball: Ball, teams: readonly [Team, Team]): Promise<number> {
    if (!ball.wicket) return 0;
    const message = wicketMessage(ball, teams);
    const due = await pushSubscriptions
      .find({ matchId: ball.matchId, loop: ball.loop, lastWicketSeq: { $lt: ball.seq }, expiresAt: { $gt: new Date(now()) } })
      .toArray();
    let sent = 0;
    const queue = [...due];
    const lane = async () => {
      for (let sub = queue.shift(); sub; sub = queue.shift()) {
        const claimed = await pushSubscriptions.updateOne(
          { _id: sub._id, lastWicketSeq: { $lt: ball.seq } },
          { $set: { lastWicketSeq: ball.seq } },
        );
        if (claimed.modifiedCount === 0) continue;
        const result = await send({ endpoint: sub.endpoint, keys: sub.keys }, message);
        if (result === 'sent') sent++;
        else if (result === 'gone') await pushSubscriptions.deleteOne({ _id: sub._id });
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, lane));
    return sent;
  }

  return {
    notify,
    /** For the worker's afterBall: starts the pushes and returns at once. Never throws. */
    afterBall(ball: Ball, teams: readonly [Team, Team]): void {
      if (!ball.wicket) return;
      notify(ball, teams).catch((error: unknown) => log(`Wicket alerts for ball ${ball.seq} failed`, error));
    },
  };
}
