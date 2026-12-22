import { z } from 'zod';

/** Everything Ask can answer. Anything else is refused as unsupported. */
export const INTENTS = [
  'score',
  'run_rate',
  'chase',
  'top_scorer',
  'batter_stats',
  'best_bowler',
  'bowler_stats',
  'last_wicket',
  'fall_of_wickets',
  'boundaries',
  'extras',
  'at_crease',
  'over_summary',
  'recent_balls',
] as const;

export type IntentName = (typeof INTENTS)[number];

export const MAX_INTENTS = 3;

/** One thing to look up. The model fills this in; it never writes the answer itself. */
export const Intent = z.object({
  intent: z.enum(INTENTS),
  /** A player as the fan named them: a surname, full name or close spelling. */
  player: z.string().trim().min(1).max(60).optional(),
  innings: z.union([z.literal(1), z.literal(2)]).optional(),
  /** An over number, counted from 1. */
  over: z.number().int().min(1).max(50).optional(),
  /** How many recent balls. */
  count: z.number().int().min(1).max(36).optional(),
});
export type Intent = z.infer<typeof Intent>;

/** The model's reply. An empty list means the question is not about this match's data. */
export const Plan = z.object({ intents: z.array(Intent).max(MAX_INTENTS) });
export type Plan = z.infer<typeof Plan>;
