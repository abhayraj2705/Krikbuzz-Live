import type { ErrorReply } from '@krikbuzz/contracts';
import type { ErrorRequestHandler } from 'express';
import { z } from 'zod';

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError(400, 'INVALID_INPUT', z.prettifyError(result.error));
  return result.data;
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  // body-parser errors carry an HTTP status
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 413) return new HttpError(413, 'BODY_TOO_LARGE', 'The request body is too large.');
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return new HttpError(status, 'INVALID_INPUT', 'The request could not be read.');
  }
  console.error(error);
  return new HttpError(500, 'INTERNAL', 'Something went wrong. Please try again.');
}

// Express recognises an error handler by its four parameters.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const { status, code, message } = toHttpError(error);
  const body: ErrorReply = { error: { code, message } };
  res.status(status).json(body);
};
