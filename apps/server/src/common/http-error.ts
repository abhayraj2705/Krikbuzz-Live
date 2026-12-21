/** An error with an HTTP status and a stable code. The error handler turns it into the JSON error reply. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = (code = 'NOT_FOUND', message = 'There is nothing at this address.') =>
  new HttpError(404, code, message);
