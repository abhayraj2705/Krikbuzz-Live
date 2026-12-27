import { createAsker, createModerator, type LlmClient, type Moderator } from '@krikbuzz/ai';
import express from 'express';
import type { Db } from 'mongodb';
import { createAuthGuards } from './middleware/auth.ts';
import { memoryLimits, type RateLimits } from './common/rate-limit.ts';
import { cors } from './middleware/cors.ts';
import { errorHandler, notFoundHandler } from './middleware/error-handler.ts';
import { adminRoutes } from './modules/admin/admin.routes.ts';
import { createAdminService } from './modules/admin/admin.service.ts';
import { askRoutes } from './modules/ask/ask.routes.ts';
import { createAskService } from './modules/ask/ask.service.ts';
import { authRoutes } from './modules/auth/auth.routes.ts';
import { chatRoutes } from './modules/chat/chat.routes.ts';
import { type Broadcast, createChatService } from './modules/chat/chat.service.ts';
import { createAuthService } from './modules/auth/auth.service.ts';
import { createTokenService } from './modules/auth/token.service.ts';
import { healthRoutes } from './modules/health/health.routes.ts';
import { matchRoutes } from './modules/matches/matches.routes.ts';
import { createLeaderboardService } from './modules/predictions/leaderboard.service.ts';
import { predictionRoutes } from './modules/predictions/predictions.routes.ts';
import { pushRoutes } from './modules/push/push.routes.ts';
import { createPushService } from './modules/push/push.service.ts';
import { createPredictionService, type PredictionWindow } from './modules/predictions/predictions.service.ts';
import { createMatchService } from './modules/matches/matches.service.ts';
import { createUserRepository } from './modules/users/user.repository.ts';

export interface AppDeps {
  db: Db;
  jwtSecret: string;
  /** The clock, passed in so tests can move it. */
  now: () => number;
  /** Which overs fans may predict. Defaults to any over not yet started. */
  predictionWindow?: PredictionWindow;
  /** Reads Ask questions. Null or missing: Ask runs on the keyword router alone. */
  llm?: LlmClient | null;
  /** Ask's model calls per UTC day. Defaults to ASK_DAILY_CAP. */
  askDailyCap?: number;
  /** Checks chat messages. Defaults to one on `llm`, or the word lists alone without it. */
  moderator?: Moderator;
  /** Sends a message to a match's connected fans. Defaults to nobody, for tests that only use HTTP. */
  broadcast?: Broadcast;
  /** Makes the rate limits for chat, cheers and Ask. In memory by default; shared in Redis with several servers. */
  limits?: RateLimits;
  /** The VAPID public key browsers subscribe to wicket alerts with. Null or missing: alerts are off. */
  vapidPublicKey?: string | null;
  /** Web origins allowed to call the API from a browser. None by default: the app is served on the API's origin. */
  corsOrigins?: readonly string[];
  log?: (message: string) => void;
}

/** Builds the Express app. Everything it depends on is passed in, so tests can supply their own. */
export function createApp({
  db,
  jwtSecret,
  now,
  predictionWindow = 'any',
  llm = null,
  askDailyCap,
  moderator = createModerator({ llm, now, log: (m) => log(m) }),
  broadcast = () => {},
  limits = memoryLimits(now),
  vapidPublicKey = null,
  corsOrigins = [],
  log = () => {},
}: AppDeps) {
  const users = createUserRepository(db);
  const tokens = createTokenService({ secret: jwtSecret, now });
  const guards = createAuthGuards({ users, tokens });

  const app = express();
  app.disable('x-powered-by');
  app.use(cors(corsOrigins));
  app.use(express.json({ limit: '10kb' }));

  app.use('/api/health', healthRoutes());
  app.use('/api/auth', authRoutes(createAuthService({ users, tokens, now })));
  app.use('/api/matches', matchRoutes(createMatchService(db), guards));
  app.use(
    '/api/matches',
    predictionRoutes(
      createPredictionService(db, { now, window: predictionWindow }),
      createLeaderboardService(db, { now }),
      guards,
    ),
  );

  const push = pushRoutes(createPushService(db, { now }), guards, vapidPublicKey);
  app.use('/api/push', push.keyRouter);
  app.use('/api/matches', push.matchRouter);

  const asker = createAsker({ llm, log, now, dailyCap: askDailyCap });
  app.use('/api/matches', askRoutes(createAskService(db, asker), guards, limits));
  app.use('/api/matches', chatRoutes(createChatService(db, { moderator, now, broadcast }), guards, limits));
  app.use(
    '/api/admin',
    adminRoutes(
      createAdminService(db, {
        now,
        broadcast,
        ai: llm && { provider: llm.provider, model: llm.model },
        askUsage: () => asker.usage(),
        moderationUsage: () => moderator.usage(),
      }),
      guards,
    ),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
