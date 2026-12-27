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
  /** Wicket alerts: a P-256 key pair, base64url, made once with `node apps/worker/scripts/vapid-keys.mjs`. */
  VAPID_PUBLIC_KEY: z.string().regex(/^[A-Za-z0-9_-]{87}$/, 'a 65-byte P-256 public key, base64url').optional(),
  VAPID_PRIVATE_KEY: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'a 32-byte P-256 private key, base64url').optional(),
  /** How push services can reach whoever runs this: a mailto: or https: URL. */
  VAPID_SUBJECT: z.string().regex(/^(mailto:|https:\/\/)\S+$/, 'a mailto: or https: URL').optional(),
});

export function loadConfig(env: NodeJS.ProcessEnv) {
  // Docker Compose passes a setting left out of infra/.env as empty text, which means the same as not set.
  const parsed = Env.safeParse(Object.fromEntries(Object.entries(env).filter(([, value]) => value !== '')));
  if (!parsed.success) throw new Error(`Bad environment:\n${z.prettifyError(parsed.error)}`);
  const { MONGO_URL, MONGO_DB, TICK_MS, REDIS_URL, COMMENTARY_MODE, LIVE_DAILY_CAP, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } =
    parsed.data;
  // Like the AI key: half a setup stops start-up, so a typo cannot silently turn wicket alerts off.
  if (!VAPID_PUBLIC_KEY !== !VAPID_PRIVATE_KEY) throw new Error('Bad environment: set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither');
  if (VAPID_PUBLIC_KEY && !VAPID_SUBJECT) throw new Error('Bad environment: VAPID_SUBJECT is needed with VAPID keys');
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
    /** Null when wicket alerts are off. */
    push:
      VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT
        ? { keys: { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY }, subject: VAPID_SUBJECT }
        : null,
  };
}
