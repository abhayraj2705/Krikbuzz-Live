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
  /** Web origins allowed to call the API from a browser, comma separated, such as https://app.example.com. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean))
    .pipe(
      z.array(
        z.string().refine((o) => URL.canParse(o) && new URL(o).origin === o, {
          message: 'each origin is a scheme and host only, such as https://app.example.com, with no path or trailing slash',
        }),
      ),
    ),
  /** The public half of the worker's VAPID key pair. Without it, wicket alerts are off. */
  VAPID_PUBLIC_KEY: z.string().regex(/^[A-Za-z0-9_-]{87}$/, 'a 65-byte P-256 public key, base64url').optional(),
});

export function loadConfig(env: NodeJS.ProcessEnv) {
  // Docker Compose passes a setting left out of infra/.env as empty text, which means the same as not set.
  const parsed = Env.safeParse(Object.fromEntries(Object.entries(env).filter(([, value]) => value !== '')));
  if (!parsed.success) throw new Error(`Bad environment:\n${z.prettifyError(parsed.error)}`);
  const { PORT, MONGO_URL, MONGO_DB, JWT_SECRET, REDIS_URL, PREDICTION_WINDOW, ASK_DAILY_CAP: askDailyCap, MODERATION_DAILY_CAP: moderationDailyCap, CORS_ORIGINS, VAPID_PUBLIC_KEY } =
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
    corsOrigins: CORS_ORIGINS,
    vapidPublicKey: VAPID_PUBLIC_KEY ?? null,
  };
}
