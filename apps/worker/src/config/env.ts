import { z } from 'zod';

const Env = z.object({
  MONGO_URL: z.string().min(1),
  MONGO_DB: z.string().min(1).default('krikbuzz'),
  TICK_MS: z.coerce.number().int().min(500).max(3000).default(2500),
});

export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = Env.safeParse(env);
  if (!parsed.success) throw new Error(`Bad environment:\n${z.prettifyError(parsed.error)}`);
  const { MONGO_URL, MONGO_DB, TICK_MS } = parsed.data;
  return { mongoUrl: MONGO_URL, mongoDb: MONGO_DB, tickMs: TICK_MS };
}
