import type { SimulateReply } from '@krikbuzz/contracts';
import { FIXTURES } from '@krikbuzz/cricket';
import { type Request, Router } from 'express';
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

  router.get('/:id/summaries', async (req, res) => {
    res.json(await matches.summaries(req.params.id));
  });

  router.post('/:id/simulate', ...guards.requireAdmin, (req: Request<{ id: string }>, res) => {
    // Every fixture always runs. This must never pause or reset one.
    const { id } = req.params;
    if (!FIXTURES.some((f) => f.id === id)) throw notFound('MATCH_NOT_FOUND', 'There is no such match.');
    const reply: SimulateReply = { matchId: id, status: 'already running' };
    res.json(reply);
  });

  return router;
}
