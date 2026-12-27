import type { AdminChatReply, AdminOverview, RetractReply } from '@krikbuzz/contracts';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { validate } from '../../common/validate.ts';
import type { AuthGuards } from '../../middleware/auth.ts';
import type { AdminService } from './admin.service.ts';

const OverviewQuery = z.object({ match: z.string().regex(/^[\w-]{1,64}$/).default('demo') });

/** Mounted under /api/admin. Every route is for admins only: 401 without a token, 403 for a fan. */
export function adminRoutes(service: AdminService, guards: AuthGuards) {
  const router = Router();
  router.use(...guards.requireAdmin);

  router.get('/overview', async (req, res) => {
    const { match } = validate(OverviewQuery, req.query);
    const reply: AdminOverview = await service.overview(match);
    res.json(reply);
  });

  router.get('/matches/:id/chat', async (req: Request<{ id: string }>, res) => {
    const reply: AdminChatReply = { messages: await service.chat(req.params.id) };
    res.json(reply);
  });

  router.post('/chat/:messageId/retract', async (req: Request<{ messageId: string }>, res) => {
    const reply: RetractReply = await service.retract(req.params.messageId);
    res.json(reply);
  });

  return router;
}
