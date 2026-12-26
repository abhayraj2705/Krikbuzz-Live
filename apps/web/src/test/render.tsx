import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { AuthProvider } from '../features/auth/AuthProvider.tsx';

/** Renders with the app's providers: a fresh query client that never retries, and auth. */
export function renderWithProviders(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrap = (node: ReactElement) => (
    <QueryClientProvider client={client}>
      <AuthProvider>{node}</AuthProvider>
    </QueryClientProvider>
  );
  const result = render(wrap(ui));
  return { ...result, client, rerender: (next: ReactElement) => result.rerender(wrap(next)) };
}

/** Signs a fan in before render, the way a returning visitor arrives. */
export function signedIn(name = 'Asha', id = 'u1', role: 'fan' | 'admin' = 'fan') {
  const session = { token: `token-${id}`, user: { id, email: `${id}@example.com`, name, role } };
  localStorage.setItem('krikbuzz.auth', JSON.stringify(session));
  return session;
}

/** The path a fetch call asked for, whichever form it was given in. */
export const urlOf = (input: RequestInfo | URL) => (input instanceof Request ? input.url : input.toString());
