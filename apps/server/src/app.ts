import express from 'express';
import type { Db } from 'mongodb';
import { createAuthGuards } from './middleware/auth.ts';
import { errorHandler, notFoundHandler } from './middleware/error-handler.ts';
import { authRoutes } from './modules/auth/auth.routes.ts';
import { createAuthService } from './modules/auth/auth.service.ts';
import { createTokenService } from './modules/auth/token.service.ts';
import { healthRoutes } from './modules/health/health.routes.ts';
import { matchRoutes } from './modules/matches/matches.routes.ts';
import { createMatchService } from './modules/matches/matches.service.ts';
import { createUserRepository } from './modules/users/user.repository.ts';

export interface AppDeps {
  db: Db;
  jwtSecret: string;
  /** The clock, passed in so tests can move it. */
  now: () => number;
}

/** Builds the Express app. Everything it depends on is passed in, so tests can supply their own. */
export function createApp({ db, jwtSecret, now }: AppDeps) {
  const users = createUserRepository(db);
  const tokens = createTokenService({ secret: jwtSecret, now });
  const guards = createAuthGuards({ users, tokens });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  app.use('/api/health', healthRoutes());
  app.use('/api/auth', authRoutes(createAuthService({ users, tokens, now })));
  app.use('/api/matches', matchRoutes(createMatchService(db), guards));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
