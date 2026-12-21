import type { AuthReply, ErrorReply } from '../packages/contracts/src/index.ts';

export interface Reply {
  status: number;
  // Either shape may come back. The tests check which one did.
  body: AuthReply & ErrorReply;
}

export function client(baseUrl: string) {
  return async (method: string, path: string, body?: unknown, token?: string): Promise<Reply> => {
    const res = await fetch(baseUrl + path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Reply['body'] };
  };
}
