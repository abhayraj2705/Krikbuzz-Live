import { Link } from '../../shared/routing/Link.tsx';
import { useAuth } from './auth-context.ts';

/** The signed-in fan's name and log out, with the way to the other page for an admin. */
export function AccountMenu({ page }: { page: 'matches' | 'match' | 'admin' }) {
  const { user, signOut } = useAuth();
  if (!user) return null;
  const linkClass = 'flex min-h-11 items-center px-1 text-ink underline underline-offset-2';
  return (
    <nav aria-label="Account" className="flex items-center gap-3 text-sm">
      <span className="hidden max-w-40 truncate text-muted sm:inline">{user.name}</span>
      {user.role === 'admin' &&
        (page !== 'admin' ? (
          <Link to="/admin" className={`${linkClass} font-semibold`}>
            Admin page
          </Link>
        ) : (
          <Link to="/" className={linkClass}>
            Back to the matches
          </Link>
        ))}
      <button type="button" onClick={signOut} className="min-h-11 px-1 text-ink underline underline-offset-2">
        Log out
      </button>
    </nav>
  );
}
