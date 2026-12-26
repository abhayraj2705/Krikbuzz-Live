import { CHAT_MESSAGES_PER_WINDOW, CHAT_WINDOW_MS, ChatBody, type ChatListReply, type ChatPostReply } from '@krikbuzz/contracts';
import { type Request, Router } from 'express';
import { HttpError } from '../../common/http-error.ts';
import { createSlidingRateLimit } from '../../common/rate-limit.ts';
import { validate } from '../../common/validate.ts';
import type { AuthGuards } from '../../middleware/auth.ts';
import type { ChatService } from './chat.service.ts';

type MatchRequest = Request<{ id: string }>;

/**
 * Mounted under /api/matches. Anyone may read the chat; posting is for signed-in fans. The order is the plan's:
 * auth, rate limit, word lists, AI, save, broadcast. A blocked message still counts against the limit, so the
 * limit also caps how often one fan can make us call the AI.
 */
export function chatRoutes(service: ChatService, guards: AuthGuards, now: () => number) {
  const router = Router();
  const limit = createSlidingRateLimit({ max: CHAT_MESSAGES_PER_WINDOW, windowMs: CHAT_WINDOW_MS, now });

  router.get('/:id/chat', async (req: MatchRequest, res) => {
    const reply: ChatListReply = { messages: await service.list(req.params.id) };
    res.json(reply);
  });

  router.post('/:id/chat', guards.requireUser, async (req: MatchRequest, res) => {
    const { text } = validate(ChatBody, req.body);
    if (!limit.take(res.locals.user!._id.toHexString())) {
      throw new HttpError(
        429,
        'TOO_MANY_MESSAGES',
        `That is ${CHAT_MESSAGES_PER_WINDOW} messages in ${CHAT_WINDOW_MS / 1000} seconds. Wait a moment.`,
      );
    }
    const reply: ChatPostReply = { message: await service.post(req.params.id, res.locals.user!, text) };
    res.status(201).json(reply);
  });

  return router;
}
