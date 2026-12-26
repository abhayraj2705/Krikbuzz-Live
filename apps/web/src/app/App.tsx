import { AdminScreen } from '../features/admin/AdminScreen.tsx';
import { MatchScreen } from '../features/matches/MatchScreen.tsx';
import { usePath } from '../shared/routing/navigation.ts';
import { Providers } from './providers.tsx';

/** /admin is the admin page; every other path is the match. */
export function App() {
  const path = usePath();
  return <Providers>{path.replace(/\/+$/, '') === '/admin' ? <AdminScreen /> : <MatchScreen matchId="demo" />}</Providers>;
}
