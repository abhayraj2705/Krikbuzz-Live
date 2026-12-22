import type { RequestHandler } from 'express';
import { HttpError } from '../common/http-error.ts';
import type { TokenService } from '../modules/auth/token.service.ts';
import type { User } from '../modules/users/user.model.ts';
import type { UserRepository } from '../modules/users/user.repository.ts';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- how Express types res.locals
  namespace Express {
    interface Locals {
      /** Set by requireUser, and by optionalUser when a valid token is sent. */
      user?: User;
    }
  }
}

export type AuthGuards = ReturnType<typeof createAuthGuards>;

export function createAuthGuards({ users, tokens }: { users: UserRepository; tokens: TokenService }) {
  /** Loads the user from the database on every request, so a role change or deletion applies at once. */
  const requireUser: RequestHandler = async (req, res, next) => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const userId = token ? tokens.verify(token) : null;
    const user = userId ? await users.findById(userId) : null;
    if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Please log in.');
    res.locals.user = user;
    next();
  };

  /** Sets res.locals.user when a valid token is sent; carries on as a visitor otherwise. */
  const optionalUser: RequestHandler = async (req, res, next) => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const userId = token ? tokens.verify(token) : null;
    const user = userId ? await users.findById(userId) : null;
    if (user) res.locals.user = user;
    next();
  };

  const requireAdmin: RequestHandler[] = [
    requireUser,
    (_req, res, next) => {
      if (res.locals.user?.role !== 'admin') throw new HttpError(403, 'ADMIN_ONLY', 'Only an admin can do this.');
      next();
    },
  ];

  return { requireUser, optionalUser, requireAdmin };
}
