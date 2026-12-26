import type { SimulateReply } from '@krikbuzz/contracts';
import { Router } from 'express';
import { notFound } from '../../common/http-error.ts';
import { validate } from '../../common/validate.ts';
import type { AuthGuards } from '../../middleware/auth.ts';
import { BallsQuery } from './matches.schemas.ts';
import type { MatchService } from './matches.service.ts';

export function matchRoutes(matches: MatchService, guards: AuthGuards) {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json({ matches: await matches.list() });
  });

  router.get('/:id/balls', async (req, res) => {
    const { since } = validate(BallsQuery, req.query);
    res.json(await matches.ballsSince(req.params.id, since));
  });

  router.get('/:id/scorecard', async (req, res) => {
    res.json(await matches.scorecard(req.params.id));
  });

  router.post('/:id/simulate', ...guards.requireAdmin, (req, res) => {
    // Only the demo exists, and it always runs. This must never pause or reset it.
    if (req.params.id !== 'demo') throw notFound('MATCH_NOT_FOUND', 'There is no such match.');
    const reply: SimulateReply = { matchId: 'demo', status: 'already running' };
    res.json(reply);
  });

  return router;
}
