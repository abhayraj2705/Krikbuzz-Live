import { templateLines, type WrittenSummary } from '@krikbuzz/ai';
import { fold, inningsHighlights, type InningsHighlights, newMatch } from '@krikbuzz/cricket';
import type { SummaryEvent } from '@krikbuzz/contracts';
import { BALL_PROJECTION, collections, SUMMARY_TTL_MS, type SummaryDoc, summaryId, summaryReply } from '@krikbuzz/store';
import type { Db } from 'mongodb';

export interface InningsSummaryDeps {
  db: Db;
  writer: { write(summary: InningsHighlights): Promise<WrittenSummary> };
  /** Sends the summary to the match's fans on every hub. Must not throw or block. */
  publish?: (matchId: string, json: string) => void;
  now: () => number;
  log: (message: string, error?: unknown) => void;
}

/**
 * Writes the summary of each finished innings (G2). Runs beside the tick loop, never in it: the last ball is
 * already stored and sent, so a slow AI call delays nothing.
 *
 * The highlights come from the stored balls, folded with the engine, so they match the scorecard exactly.
 * The template summary is stored and sent at once; if the AI then rewords it and the lines pass the checks,
 * the summary is updated and sent again. Writing twice for one innings changes nothing: the first wins.
 */
export function createInningsSummaries({ db, writer, publish, now, log }: InningsSummaryDeps) {
  const { matches, balls, summaries } = collections(db);

  const send = (doc: SummaryDoc) => {
    const event: SummaryEvent = { type: 'summary', summary: summaryReply(doc) };
    try {
      publish?.(doc.matchId, JSON.stringify(event));
    } catch (error) {
      log('Summary publish failed', error);
    }
  };

  async function make(matchId: string, loop: number, innings: 1 | 2): Promise<SummaryDoc | null> {
    const _id = summaryId(matchId, loop, innings);
    if (await summaries.findOne({ _id }, { projection: { _id: 1 } })) return null;
    const match = await matches.findOne({ _id: matchId }, { projection: { teams: 1 } });
    if (!match) return null;
    const stored = await balls.find({ matchId, loop }, { sort: { seq: 1 }, projection: BALL_PROJECTION }).toArray();
    const state = fold(newMatch(match.teams, loop), stored);
    if (!state.innings[innings - 1]?.complete) return null; // not over yet, or the loop's balls have expired

    const highlights = inningsHighlights(state, innings, stored);
    const createdAt = new Date(now());
    const doc: SummaryDoc = {
      _id,
      matchId,
      loop,
      ...highlights,
      lines: templateLines(highlights),
      source: 'template',
      createdAt,
      expiresAt: new Date(createdAt.getTime() + SUMMARY_TTL_MS),
    };
    const inserted = await summaries.updateOne({ _id }, { $setOnInsert: doc }, { upsert: true });
    if (inserted.upsertedCount === 0) return null; // another run got there first
    send(doc);

    const written = await writer.write(highlights);
    if (written.source !== 'ai') return doc;
    const upgraded = await summaries.updateOne({ _id, source: 'template' }, { $set: { lines: written.lines, source: 'ai' } });
    if (upgraded.modifiedCount === 0) return doc;
    const better = { ...doc, lines: written.lines, source: 'ai' as const };
    send(better);
    return better;
  }

  /** Never rejects, so callers can fire and forget. */
  const safeMake = (matchId: string, loop: number, innings: 1 | 2) =>
    make(matchId, loop, innings).catch((error: unknown) => {
      log(`Summary of ${matchId} ${loop}/${innings} not written`, error);
      return null;
    });

  return {
    /** The summary for an innings, written if missing. The promise is for tests; it never rejects. */
    make: safeMake,

    /** After each stored ball: starts the summary when the ball ended an innings, and returns at once. */
    afterBall(ball: { matchId: string; loop: number; innings: number; inningsComplete: boolean }): void {
      if (ball.inningsComplete) void safeMake(ball.matchId, ball.loop, ball.innings === 2 ? 2 : 1);
    },

    /**
     * Writes summaries a crash left unwritten: the finished innings of the match's current loop, and of the
     * loop before, whose last innings may have ended just before the crash.
     */
    async backfill(matchId: string): Promise<void> {
      const match = await matches.findOne({ _id: matchId }, { projection: { loop: 1 } });
      if (!match || match.loop === 0) return;
      for (const loop of [match.loop - 1, match.loop]) {
        if (loop < 1) continue;
        for (const innings of [1, 2] as const) await safeMake(matchId, loop, innings);
      }
    },
  };
}
