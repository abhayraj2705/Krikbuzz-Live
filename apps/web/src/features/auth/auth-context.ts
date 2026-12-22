import type { AuthReply, PublicUser } from '@krikbuzz/contracts';
import { createContext, useContext } from 'react';

export interface AuthState {
  user: PublicUser | null;
  token: string | null;
  signIn: (reply: AuthReply) => void;
  /** Also called when the API says the token is no longer valid. */
  signOut: () => void;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs an AuthProvider');
  return auth;
}
