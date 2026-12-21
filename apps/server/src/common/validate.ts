import { z } from 'zod';
import { HttpError } from './http-error.ts';

/** Parses untrusted input, or throws a 400 that says what is wrong. */
export function validate<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError(400, 'INVALID_INPUT', z.prettifyError(result.error));
  return result.data;
}
