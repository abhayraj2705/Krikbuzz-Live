import { Scoreboard } from '../features/matches/Scoreboard.tsx';
import { Providers } from './providers.tsx';

export function App() {
  return (
    <Providers>
      <div className="mx-auto flex min-h-dvh max-w-3xl flex-col">
        <header className="px-4 pt-4">
          <h1 className="text-xl font-bold">Krikbuzz Live</h1>
        </header>
        {/* The scoreboard stays on top; the feed, predictions, leaderboard, chat and Ask tabs arrive in later phases. */}
        <main className="sticky top-0 bg-slate-900">
          <Scoreboard matchId="demo" />
        </main>
      </div>
    </Providers>
  );
}
