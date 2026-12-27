import type { BallMessage, MatchListItem, OverStat, ScorecardReply, SummariesReply } from '@krikbuzz/contracts';
import { matchSummary, scorecard } from '@krikbuzz/cricket';
import { BALL_PROJECTION, type Ball, collections, summaryReply } from '@krikbuzz/store';
import type { Db } from 'mongodb';
import { notFound } from '../../common/http-error.ts';

/** A stored ball, as JSON, must be exactly what the web app reads. This line fails to compile if they drift apart. */
type BallJson = Omit<Ball, 'createdAt'> & { createdAt: string };
export type BallMatchesContract = [BallJson, BallMessage] extends [BallMessage, BallJson] ? true : never;
const ballMatchesContract: BallMatchesContract = true;
void ballMatchesContract;

/** The most balls one reply can hold. The replay window is about 750. */
const MAX_BALLS = 2000;
/** Summaries in one reply: both innings of this match and the last. */
const MAX_SUMMARIES = 4;

export type MatchService = ReturnType<typeof createMatchService>;

/** Read-only views of matches. The worker is the only writer. */
export function createMatchService(db: Db) {
  const { matches, balls, summaries } = collections(db);

  async function liveMatch(id: string) {
    const match = await matches.findOne({ _id: id });
    if (!match?.state) throw notFound('MATCH_NOT_FOUND', 'There is no such match.');
    return { ...match, state: match.state };
  }

  /**
   * Runs and wickets in each over of the current match, by innings, added up from its stored balls: about 250
   * at most, read through the (matchId, seq) index. Balls newer than the match read here are left out, so the
   * overs always add up to the card's own totals.
   */
  async function oversOf(match: Awaited<ReturnType<typeof liveMatch>>): Promise<Map<number, OverStat[]>> {
    const { loop } = match.state;
    const from = match.loopStarts.find((s) => s.loop === loop)?.seq ?? 1;
    const rows = await balls
      .aggregate<{ _id: { innings: number; over: number }; runs: number; wickets: number }>([
        { $match: { matchId: match._id, seq: { $gte: from, $lte: match.lastSeq }, loop } },
        {
          $group: {
            _id: { innings: '$innings', over: '$over' },
            runs: { $sum: '$runs' },
            wickets: { $sum: { $cond: [{ $ifNull: ['$wicket', false] }, 1, 0] } },
          },
        },
        { $sort: { '_id.innings': 1, '_id.over': 1 } },
      ])
      .toArray();
    const byInnings = new Map<number, OverStat[]>();
    for (const { _id, runs, wickets } of rows) {
      const overs = byInnings.get(_id.innings) ?? [];
      overs.push({ over: _id.over, runs, wickets });
      byInnings.set(_id.innings, overs);
    }
    return byInnings;
  }

  return {
    async list(): Promise<MatchListItem[]> {
      const all = await matches.find({ state: { $ne: null } }, { sort: { createdAt: 1, _id: 1 } }).toArray();
      return all.map((m) => ({
        id: m._id,
        name: `${m.teams[0].name} vs ${m.teams[1].name}`,
        status: m.status,
        teams: m.teams.map(({ id, name, shortName }) => ({ id, name, shortName })),
        lastSeq: m.lastSeq,
        ...matchSummary(m.state!),
      }));
    },

    /** Every ball after `since` within the replay window, oldest first. */
    async ballsSince(id: string, since: number) {
      const match = await liveMatch(id);
      const oldestSeq = match.loopStarts[0]?.seq ?? 1;
      const found = await balls
        .find(
          { matchId: match._id, seq: { $gt: Math.max(since, oldestSeq - 1), $lte: match.lastSeq } },
          { sort: { seq: 1 }, limit: MAX_BALLS, projection: BALL_PROJECTION },
        )
        .toArray();
      // since=0 asks for everything we keep, so it is never truncated.
      const truncated = since > 0 && since < oldestSeq - 1;
      return { balls: found, oldestSeq, ...(truncated ? { truncated } : {}) };
    },

    async scorecard(id: string): Promise<ScorecardReply> {
      const match = await liveMatch(id);
      const card = scorecard(match.state);
      const byOver = await oversOf(match);
      return {
        matchId: match._id,
        lastSeq: match.lastSeq,
        ...card,
        innings: card.innings.map((i) => ({ ...i, overs: byOver.get(i.number) ?? [] })),
      };
    },

    /** The newest innings summaries, newest first: this match's finished innings, then the last match's. */
    async summaries(id: string): Promise<SummariesReply> {
      const match = await liveMatch(id);
      const found = await summaries
        .find({ matchId: match._id, loop: { $gte: match.loop - 1 } }, { sort: { loop: -1, innings: -1 }, limit: MAX_SUMMARIES })
        .toArray();
      return { summaries: found.map(summaryReply) };
    },
  };
}
