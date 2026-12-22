import { PredictionBody } from '@krikbuzz/contracts';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { validate } from '../../common/validate.ts';
import type { AuthGuards } from '../../middleware/auth.ts';
import type { LeaderboardService } from './leaderboard.service.ts';
import type { PredictionService } from './predictions.service.ts';

const LeaderboardQuery = z.object({
  loop: z
    .string()
    .regex(/^[1-9]\d{0,8}$/, 'loop must be a positive integer')
    .transform(Number)
    .optional(),
});

/** The auth middleware in front hides the path's types from Express, so the handlers name them. */
type MatchRequest = Request<{ id: string }>;

/** Mounted under /api/matches. */
export function predictionRoutes(predictions: PredictionService, leaderboard: LeaderboardService, guards: AuthGuards) {
  const router = Router();

  router.post('/:id/predictions', guards.requireUser, async (req: MatchRequest, res) => {
    const body = validate(PredictionBody, req.body);
    const prediction = await predictions.predict(req.params.id, res.locals.user!, body);
    res.status(201).json({ prediction });
  });

  router.get('/:id/predictions/me', guards.requireUser, async (req: MatchRequest, res) => {
    res.json({ predictions: await predictions.mine(req.params.id, res.locals.user!._id) });
  });

  router.get('/:id/leaderboard', guards.optionalUser, async (req: MatchRequest, res) => {
    const { loop } = validate(LeaderboardQuery, req.query);
    res.json(await leaderboard.get(req.params.id, { loop, userId: res.locals.user?._id.toHexString() }));
  });

  return router;
}
