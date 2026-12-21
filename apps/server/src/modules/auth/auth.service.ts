import { hash, verify } from '@node-rs/argon2';
import type { AuthReply } from '@krikbuzz/contracts';
import { HttpError } from '../../common/http-error.ts';
import { toPublicUser, type NewUser, type User } from '../users/user.model.ts';
import type { UserRepository } from '../users/user.repository.ts';
import { LoginThrottle } from './login-throttle.ts';
import type { TokenService } from './token.service.ts';

interface AuthServiceDeps {
  users: UserRepository;
  tokens: TokenService;
  now: () => number;
}

export type AuthService = ReturnType<typeof createAuthService>;

export function createAuthService({ users, tokens, now }: AuthServiceDeps) {
  const throttle = new LoginThrottle({ max: 10, windowMs: 5 * 60_000, now });
  // Checked when the email is unknown, so both kinds of failure take about the same time.
  const decoyHash = hash('no account has this password');

  const reply = (user: User): AuthReply => ({ token: tokens.sign(user._id.toHexString()), user: toPublicUser(user) });

  return {
    async signup(input: NewUser): Promise<AuthReply> {
      const user = await users.createFan(input);
      if (!user) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
      return reply(user);
    },

    async login({ email, password }: { email: string; password: string }): Promise<AuthReply> {
      if (throttle.blocked(email)) {
        throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed logins. Try again in a few minutes.');
      }
      // Count before the slow check, so parallel guesses cannot slip past the limit.
      throttle.fail(email);
      const user = await users.findByEmail(email);
      const matches = await verify(user?.passwordHash ?? (await decoyHash), password);
      if (!user || !matches) throw new HttpError(401, 'BAD_CREDENTIALS', 'Wrong email or password.');
      throttle.clear(email);
      return reply(user);
    },
  };
}
