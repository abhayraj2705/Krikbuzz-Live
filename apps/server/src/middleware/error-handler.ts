import type { ErrorReply } from '@krikbuzz/contracts';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { HttpError, notFound } from '../common/http-error.ts';

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  // Body-parser errors carry an HTTP status.
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 413) return new HttpError(413, 'BODY_TOO_LARGE', 'The request body is too large.');
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return new HttpError(status, 'INVALID_INPUT', 'The request could not be read.');
  }
  console.error(error);
  return new HttpError(500, 'INTERNAL', 'Something went wrong. Please try again.');
}

/** Any route nobody handled. */
export const notFoundHandler: RequestHandler = () => {
  throw notFound();
};

// Express recognises an error handler by its four parameters.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const { status, code, message } = toHttpError(error);
  const body: ErrorReply = { error: { code, message } };
  res.status(status).json(body);
};
