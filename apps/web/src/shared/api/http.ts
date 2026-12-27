import type { ErrorReply } from '@krikbuzz/contracts';
import { apiUrl } from './backend.ts';

/** Every failed request becomes one of these: the API's own code, HTTP_<status>, or NETWORK (status 0). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function readError(res: Response): Promise<ApiError> {
  try {
    const { error } = (await res.json()) as ErrorReply;
    return new ApiError(res.status, error.code, error.message);
  } catch {
    return new ApiError(res.status, `HTTP_${res.status}`, `The server replied with ${res.status}.`);
  }
}

/** Fetches JSON from our API. Paths are like /api/matches; apiUrl adds the API's origin when it has its own. */
export async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { ...init, headers: { accept: 'application/json', ...init?.headers } });
  } catch {
    throw new ApiError(0, 'NETWORK', 'You seem to be offline.');
  }
  if (!res.ok) throw await readError(res);
  if (res.status === 204) return undefined as T; // no content, as DELETE answers
  return (await res.json()) as T;
}

export const authHeader = (token?: string | null): Record<string, string> =>
  token ? { authorization: `Bearer ${token}` } : {};

/** Sends a JSON body, with the token when there is one. */
export function sendJson<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body: unknown, token?: string | null): Promise<T> {
  return getJson<T>(path, {
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...authHeader(token) },
  });
}
