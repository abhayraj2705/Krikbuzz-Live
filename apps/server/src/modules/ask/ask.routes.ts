import { AskBody } from '@krikbuzz/contracts';
import { type Request, Router } from 'express';
import { HttpError } from '../../common/http-error.ts';
import type { RateLimits } from '../../common/rate-limit.ts';
import { validate } from '../../common/validate.ts';
import type { AuthGuards } from '../../middleware/auth.ts';
import type { AskService } from './ask.service.ts';

export const ASKS_PER_MINUTE = 30;

type MatchRequest = Request<{ id: string }>;

/** Mounted under /api/matches. Fans only, so each question has a person to count it against. */
export function askRoutes(service: AskService, guards: AuthGuards, limits: RateLimits) {
  const router = Router();
  const limit = limits({ name: 'ask', max: ASKS_PER_MINUTE, windowMs: 60_000 });

  router.post('/:id/ask', guards.requireUser, async (req: MatchRequest, res) => {
    const { question } = validate(AskBody, req.body);
    if (!(await limit.take(res.locals.user!._id.toHexString()))) {
      throw new HttpError(429, 'TOO_MANY_QUESTIONS', `That is ${ASKS_PER_MINUTE} questions this minute. Try again shortly.`);
    }
    res.json(await service.ask(req.params.id, question));
  });

  return router;
}
