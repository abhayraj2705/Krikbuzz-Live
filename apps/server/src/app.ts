import express from 'express';
import { type AuthDeps, createAuth } from './auth.ts';
import { errorHandler, HttpError } from './errors.ts';
import { createMatchRoutes } from './matches.ts';

export function createApp(deps: AuthDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  const auth = createAuth(deps);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', auth.router);
  app.use('/api/matches', createMatchRoutes(deps.db));

  app.post('/api/matches/:id/simulate', async (req, res) => {
    await auth.requireAdmin(req);
    if (req.params.id !== 'demo') throw new HttpError(404, 'MATCH_NOT_FOUND', 'There is no such match.');
    // The demo match always runs. This must never pause or reset it.
    res.json({ matchId: 'demo', status: 'already running' });
  });

  app.use(() => {
    throw new HttpError(404, 'NOT_FOUND', 'There is nothing at this address.');
  });
  app.use(errorHandler);
  return app;
}
