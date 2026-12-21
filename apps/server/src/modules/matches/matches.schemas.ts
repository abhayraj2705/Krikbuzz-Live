import { z } from 'zod';

/** `since`: a plain non-negative integer, with no sign, decimals or exponent. Missing means 0. */
export const BallsQuery = z.object({
  since: z
    .string()
    .regex(/^\d{1,15}$/, 'since must be a non-negative integer')
    .transform(Number)
    .default(0),
});
