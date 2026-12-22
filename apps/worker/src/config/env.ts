import { llmConfigFromEnv } from '@krikbuzz/ai';
import { z } from 'zod';

const Env = z.object({
  MONGO_URL: z.string().min(1),
  MONGO_DB: z.string().min(1).default('krikbuzz'),
  TICK_MS: z.coerce.number().int().min(500).max(3000).default(2500),
  /** Optional: without it, hubs still find each ball within half a second by polling MongoDB. */
  REDIS_URL: z.string().min(1).optional(),
  /** bank: hand-written lines only. live: the bank line at once, then an AI line when one arrives in time. */
  COMMENTARY_MODE: z.enum(['bank', 'live']).default('live'),
  /** Live calls allowed per UTC day. The default covers every ball at the default tick. */
  LIVE_DAILY_CAP: z.coerce.number().int().min(0).default(40_000),
});

export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = Env.safeParse(env);
  if (!parsed.success) throw new Error(`Bad environment:\n${z.prettifyError(parsed.error)}`);
  const { MONGO_URL, MONGO_DB, TICK_MS, REDIS_URL, COMMENTARY_MODE, LIVE_DAILY_CAP } = parsed.data;
  // Throws on a provider with no key, so a typo cannot silently turn the AI off.
  const llm = llmConfigFromEnv(env);
  return {
    mongoUrl: MONGO_URL,
    mongoDb: MONGO_DB,
    tickMs: TICK_MS,
    redisUrl: REDIS_URL ?? null,
    /** Null when commentary is bank only, or no AI is configured. */
    llm: COMMENTARY_MODE === 'live' ? llm : null,
    liveDailyCap: LIVE_DAILY_CAP,
  };
}
