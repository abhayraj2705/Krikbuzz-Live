import { hash, verify } from '@node-rs/argon2';
import { type AuthReply, LoginBody, SignupBody } from '@krikbuzz/contracts';
import { type Request, Router } from 'express';
import jwt from 'jsonwebtoken';
import { type Db, ObjectId, type WithId } from 'mongodb';
import { HttpError, parse } from './errors.ts';
import { LoginThrottle } from './login-throttle.ts';
import { createFan, toPublic, type UserDoc, users } from './users.ts';

const TOKEN_SECONDS = 24 * 60 * 60;

export interface AuthDeps {
  db: Db;
  jwtSecret: string;
  now: () => number;
}

export function createAuth({ db, jwtSecret, now }: AuthDeps) {
  const throttle = new LoginThrottle({ max: 10, windowMs: 5 * 60_000, now });
  // Checked when the email is unknown, so both failures take about the same time.
  const decoyHash = hash('no account has this password');
  const seconds = () => Math.floor(now() / 1000);

  const reply = (user: WithId<UserDoc>): AuthReply => ({
    token: jwt.sign({ sub: user._id.toHexString(), iat: seconds() }, jwtSecret, {
      algorithm: 'HS256',
      expiresIn: TOKEN_SECONDS,
    }),
    user: toPublic(user),
  });

  const router = Router();

  router.post('/signup', async (req, res) => {
    const user = await createFan(db, parse(SignupBody, req.body));
    if (!user) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    res.status(201).json(reply(user));
  });

  router.post('/login', async (req, res) => {
    const { email, password } = parse(LoginBody, req.body);
    if (throttle.blocked(email)) {
      throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed logins. Try again in a few minutes.');
    }
    // Count before the slow check, so parallel guesses cannot slip past the limit.
    throttle.fail(email);
    const user = await users(db).findOne({ email });
    const matches = await verify(user?.passwordHash ?? (await decoyHash), password);
    if (!user || !matches) throw new HttpError(401, 'BAD_CREDENTIALS', 'Wrong email or password.');
    throttle.clear(email);
    res.json(reply(user));
  });

  /** Loads the user fresh each time, so a role change or deletion applies at once. */
  async function requireUser(req: Request): Promise<WithId<UserDoc>> {
    const unauthorised = new HttpError(401, 'UNAUTHENTICATED', 'Please log in.');
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw unauthorised;
    let payload: string | jwt.JwtPayload;
    try {
      payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'], clockTimestamp: seconds() });
    } catch {
      throw unauthorised;
    }
    if (typeof payload === 'string' || !payload.sub) throw unauthorised;
    const user = await users(db).findOne({ _id: new ObjectId(payload.sub) });
    if (!user) throw unauthorised;
    return user;
  }

  async function requireAdmin(req: Request): Promise<WithId<UserDoc>> {
    const user = await requireUser(req);
    if (user.role !== 'admin') throw new HttpError(403, 'ADMIN_ONLY', 'Only an admin can do this.');
    return user;
  }

  return { router, requireUser, requireAdmin };
}
