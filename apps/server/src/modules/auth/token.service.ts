import jwt from 'jsonwebtoken';

const TOKEN_SECONDS = 24 * 60 * 60;

export type TokenService = ReturnType<typeof createTokenService>;

/** Signs and checks 24-hour HS256 tokens. The clock is passed in so tests can move it. */
export function createTokenService({ secret, now }: { secret: string; now: () => number }) {
  const seconds = () => Math.floor(now() / 1000);

  return {
    sign: (userId: string) =>
      jwt.sign({ sub: userId, iat: seconds() }, secret, { algorithm: 'HS256', expiresIn: TOKEN_SECONDS }),

    /** The user id in a valid, unexpired token, or null. */
    verify(token: string): string | null {
      try {
        const payload = jwt.verify(token, secret, { algorithms: ['HS256'], clockTimestamp: seconds() });
        return typeof payload === 'object' && payload.sub ? payload.sub : null;
      } catch {
        return null;
      }
    },
  };
}
