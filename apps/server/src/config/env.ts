import { ASK_DAILY_CAP, llmConfigFromEnv, MODERATION_DAILY_CAP } from '@krikbuzz/ai';
import { z } from 'zod';

const Env = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  MONGO_URL: z.string().min(1),
  MONGO_DB: z.string().min(1).default('krikbuzz'),
  JWT_SECRET: z.string().min(32),
  /** Optional: without it, hubs find each ball within half a second by polling MongoDB. */
  REDIS_URL: z.string().min(1).optional(),
  /** any: fans may predict any over not yet started. next: only the next over, the strict reading of the brief. */
  PREDICTION_WINDOW: z.enum(['any', 'next']).default('any'),
  /** Ask's model calls per UTC day, across all fans. Past it, Ask reads questions by keywords. */
  ASK_DAILY_CAP: z.coerce.number().int().min(0).default(ASK_DAILY_CAP),
  /** Chat moderation's AI calls per UTC day, across all fans. Past it, only the word lists run. */
  MODERATION_DAILY_CAP: z.coerce.number().int().min(0).default(MODERATION_DAILY_CAP),
});

export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = Env.safeParse(env);
  if (!parsed.success) throw new Error(`Bad environment:\n${z.prettifyError(parsed.error)}`);
  const { PORT, MONGO_URL, MONGO_DB, JWT_SECRET, REDIS_URL, PREDICTION_WINDOW, ASK_DAILY_CAP: askDailyCap, MODERATION_DAILY_CAP: moderationDailyCap } =
    parsed.data;
  return {
    port: PORT,
    mongoUrl: MONGO_URL,
    mongoDb: MONGO_DB,
    jwtSecret: JWT_SECRET,
    redisUrl: REDIS_URL ?? null,
    predictionWindow: PREDICTION_WINDOW,
    /** Reads Ask questions; null runs Ask on keywords. Throws on a provider with no key. */
    llm: llmConfigFromEnv(env),
    askDailyCap,
    moderationDailyCap,
  };
}
