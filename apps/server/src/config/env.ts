import { z } from 'zod';

const Env = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  MONGO_URL: z.string().min(1),
  MONGO_DB: z.string().min(1).default('krikbuzz'),
  JWT_SECRET: z.string().min(32),
  /** Optional: without it, hubs find each ball within half a second by polling MongoDB. */
  REDIS_URL: z.string().min(1).optional(),
});

export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = Env.safeParse(env);
  if (!parsed.success) throw new Error(`Bad environment:\n${z.prettifyError(parsed.error)}`);
  const { PORT, MONGO_URL, MONGO_DB, JWT_SECRET, REDIS_URL } = parsed.data;
  return { port: PORT, mongoUrl: MONGO_URL, mongoDb: MONGO_DB, jwtSecret: JWT_SECRET, redisUrl: REDIS_URL ?? null };
}
