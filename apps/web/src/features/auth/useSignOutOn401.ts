import { useEffect } from 'react';
import { ApiError } from '../../shared/api/http.ts';
import { useAuth } from './auth-context.ts';

/** A token the API no longer accepts means the fan must log in again. */
export function useSignOutOn401(error: unknown) {
  const { signOut } = useAuth();
  useEffect(() => {
    if (error instanceof ApiError && error.status === 401) signOut();
  }, [error, signOut]);
}
