import { MatchScreen } from '../features/matches/MatchScreen.tsx';
import { Providers } from './providers.tsx';

export function App() {
  return (
    <Providers>
      <MatchScreen matchId="demo" />
    </Providers>
  );
}
