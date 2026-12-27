import { AdminScreen } from '../features/admin/AdminScreen.tsx';
import { MatchesScreen } from '../features/matches/MatchesScreen.tsx';
import { MatchScreen } from '../features/matches/MatchScreen.tsx';
import { usePath } from '../shared/routing/navigation.ts';
import { Providers } from './providers.tsx';

const MATCH_PATH = /^\/match\/([\w-]{1,64})$/;

function Page() {
  const path = usePath().replace(/\/+$/, '');
  if (path === '/admin') return <AdminScreen />;
  const matchId = MATCH_PATH.exec(path)?.[1];
  // Keyed, so changing match starts afresh: its own feed, tab and celebrations.
  return matchId ? <MatchScreen key={matchId} matchId={matchId} /> : <MatchesScreen />;
}

/** /admin is the admin page, /match/:id one match, and every other path the list of live matches. */
export function App() {
  return (
    <Providers>
      <Page />
    </Providers>
  );
}
