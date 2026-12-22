import type { Asker } from '@krikbuzz/ai';
import type { AskReply } from '@krikbuzz/contracts';
import { currentInnings, scoreOf } from '@krikbuzz/cricket';
import { collections } from '@krikbuzz/store';
import type { Db } from 'mongodb';
import { notFound } from '../../common/http-error.ts';

export type AskService = ReturnType<typeof createAskService>;

/** Answers fans' questions from one consistent read of the match: its state and the balls up to lastSeq. */
export function createAskService(db: Db, asker: Asker) {
  const { matches, balls } = collections(db);

  return {
    async ask(matchId: string, question: string): Promise<AskReply> {
      const match = await matches.findOne({ _id: matchId });
      if (!match) throw notFound('MATCH_NOT_FOUND', 'There is no such match.');
      const start = match.loopStarts.find((s) => s.loop === match.loop)?.seq;
      if (!match.state || start === undefined || match.lastSeq < start) {
        return { ...(await asker.ask(question, null)), asOfSeq: match.lastSeq, asOfOver: '0.0' };
      }
      // The state is as of lastSeq, so the balls stop there too, even if the worker has stored more since.
      const loopBalls = await balls
        .find({ matchId, loop: match.loop, seq: { $gte: start, $lte: match.lastSeq } }, { sort: { seq: 1 } })
        .toArray();
      const result = await asker.ask(question, { state: match.state, balls: loopBalls });
      return { ...result, asOfSeq: match.lastSeq, asOfOver: scoreOf(currentInnings(match.state)).overs };
    },
  };
}
