import { matchSummary, scorecard } from '@krikbuzz/cricket';
import { BALL_PROJECTION, collections } from '@krikbuzz/store';
import { Router } from 'express';
import type { Db } from 'mongodb';
import { z } from 'zod';
import { HttpError, parse } from './errors.ts';

// A plain non-negative integer: no sign, decimals or exponent. Missing means 0.
const BallsQuery = z.object({
  since: z
    .string()
    .regex(/^\d{1,15}$/, 'since must be a non-negative integer')
    .transform(Number)
    .default(0),
});

/** The most balls one reply can hold. The replay window is about 750. */
const MAX_BALLS = 2000;

export function createMatchRoutes(db: Db) {
  const { matches, balls } = collections(db);
  const router = Router();

  async function liveMatch(id: string) {
    const match = await matches.findOne({ _id: id });
    if (!match?.state) throw new HttpError(404, 'MATCH_NOT_FOUND', 'There is no such match.');
    return { ...match, state: match.state };
  }

  router.get('/', async (_req, res) => {
    const all = await matches.find({ state: { $ne: null } }).toArray();
    res.json({
      matches: all.map((m) => ({
        id: m._id,
        name: `${m.teams[0].name} vs ${m.teams[1].name}`,
        status: m.status,
        teams: m.teams.map(({ id, name, shortName }) => ({ id, name, shortName })),
        lastSeq: m.lastSeq,
        ...matchSummary(m.state!),
      })),
    });
  });

  router.get('/:id/balls', async (req, res) => {
    const { since } = parse(BallsQuery, req.query);
    const match = await liveMatch(req.params.id);
    const oldestSeq = match.loopStarts[0]?.seq ?? 1;
    const found = await balls
      .find(
        { matchId: match._id, seq: { $gt: Math.max(since, oldestSeq - 1), $lte: match.lastSeq } },
        { sort: { seq: 1 }, limit: MAX_BALLS, projection: BALL_PROJECTION },
      )
      .toArray();
    // since=0 asks for everything we keep, so it is never truncated.
    const truncated = since > 0 && since < oldestSeq - 1;
    res.json({ balls: found, oldestSeq, ...(truncated ? { truncated } : {}) });
  });

  router.get('/:id/scorecard', async (req, res) => {
    const match = await liveMatch(req.params.id);
    res.json({ matchId: match._id, lastSeq: match.lastSeq, ...scorecard(match.state) });
  });

  return router;
}
