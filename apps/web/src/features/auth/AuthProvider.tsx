import type { AuthReply } from '@krikbuzz/contracts';
import { type ReactNode, useMemo, useState } from 'react';
import { AuthContext, type AuthState } from './auth-context.ts';

const STORAGE_KEY = 'krikbuzz.auth';

function readSession(): AuthReply | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;
    const session = JSON.parse(stored) as Partial<AuthReply>;
    return typeof session.token === 'string' && session.user ? (session as AuthReply) : null;
  } catch {
    return null; // unreadable or blocked storage: start signed out
  }
}

function writeSession(session: AuthReply | null) {
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // the session lasts for this visit only
  }
}

/** Keeps the logged-in fan and their token. The token lasts 24 hours; a 401 from the API signs out. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(readSession);

  const value = useMemo<AuthState>(
    () => ({
      user: session?.user ?? null,
      token: session?.token ?? null,
      signIn: (reply) => {
        writeSession(reply);
        setSession(reply);
      },
      signOut: () => {
        writeSession(null);
        setSession(null);
      },
    }),
    [session],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
