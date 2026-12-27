import { type PushKeyReply, PushSubscribeBody, PushUnsubscribeBody } from '@krikbuzz/contracts';
import { type Request, Router } from 'express';
import { HttpError } from '../../common/http-error.ts';
import { validate } from '../../common/validate.ts';
import type { AuthGuards } from '../../middleware/auth.ts';
import type { PushService } from './push.service.ts';

type MatchRequest = Request<{ id: string }>;

/** Wicket alerts. GET /api/push/key, and POST and DELETE /api/matches/:id/push for signed-in fans. */
export function pushRoutes(service: PushService, guards: AuthGuards, publicKey: string | null) {
  const keyRouter = Router();
  keyRouter.get('/key', (_req, res) => {
    const reply: PushKeyReply = { publicKey };
    res.json(reply);
  });

  const matchRouter = Router();
  const enabled = () => {
    if (!publicKey) throw new HttpError(503, 'PUSH_UNAVAILABLE', 'Wicket alerts are not set up on this server.');
  };

  matchRouter.post('/:id/push', guards.requireUser, async (req: MatchRequest, res) => {
    enabled();
    const body = validate(PushSubscribeBody, req.body);
    res.status(201).json(await service.subscribe(req.params.id, res.locals.user!._id, body));
  });

  matchRouter.delete('/:id/push', guards.requireUser, async (req: MatchRequest, res) => {
    const { endpoint } = validate(PushUnsubscribeBody, req.body);
    await service.unsubscribe(req.params.id, res.locals.user!._id, endpoint);
    res.status(204).end();
  });

  return { keyRouter, matchRouter };
}
