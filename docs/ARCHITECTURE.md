# Architecture

What exists today. The full design is in the [implementation plan](../Krikbuzz_Live_Implementation_Plan.md).

```
client -> Caddy (HTTPS, one origin) -> server (Express) --+
                                                          +--> MongoDB (one-node replica set)
                                       worker (one only) -+
```

- `packages/cricket`: the scoring engine and simulator. No I/O. `applyBall(state, delivery)` is the one definition of scoring, used by the worker, recovery and the tests.
- `packages/store`: MongoDB collections, document types and indexes.
- `packages/contracts`: request schemas and types shared with clients.
- `apps/server`: the REST API. `createApp({db, jwtSecret, now})` takes everything it depends on, so tests control the clock and the database.
- `apps/worker`: bowls a ball every 2.5 s against absolute deadlines.
- `tests/integration`: the apps against a real MongoDB. `tests/contract`: any running deployment, over HTTP.

## Backend layout

The server is split by feature. Inside each feature, routes handle HTTP, services hold the logic, and repositories own the database. Every part receives what it needs as arguments, so tests can pass in a real database and a fake clock.

```
apps/server/src/
  main.ts                 start-up and graceful shutdown
  app.ts                  builds the Express app and wires the parts together
  config/env.ts           reads and checks environment variables
  db/connect.ts           connects to MongoDB and creates indexes
  common/                 HttpError and request validation
  middleware/
    auth.ts               requireUser and requireAdmin
    error-handler.ts      the JSON error reply, and 404 for unknown routes
  modules/
    health/               GET /api/health
    auth/                 signup and login routes, AuthService, TokenService, LoginThrottle
    users/                the user model and UserRepository
    matches/              match, ball and scorecard routes, MatchService, query schemas
  scripts/seed-admin.ts   creates or resets the admin

apps/worker/src/
  main.ts                 start-up and graceful shutdown
  config/env.ts           reads and checks environment variables
  match/match-worker.ts   bowls, rolls over and recovers the match
  scheduler/tick-loop.ts  runs the worker on absolute deadlines
```

## Frontend layout

The web app is React, Vite, Tailwind and TanStack Query. It is split by feature, the same way as the server: a feature owns its API calls, hooks and components, and `shared/` holds what several features use.

```
apps/web/src/
  main.tsx                entry point
  app/
    App.tsx               the page shell
    providers.tsx         the query client and other app-wide providers
  features/
    matches/
      api.ts              fetchMatches and the useMatch hook
      Scoreboard.tsx      the live score, with loading, error and empty states
  shared/
    api/http.ts           getJson and ApiError: one way to call the API
    ui/                   Skeleton and ErrorState
  styles/index.css        Tailwind
  test/setup.ts           Testing Library setup
```

Later phases add `features/feed`, `predictions`, `leaderboard`, `chat`, `ask` and `auth` in the same shape. The app calls relative paths such as `/api/matches`. In development, Vite forwards `/api` and `/ws` to the Compose stack on port 8080.

Unit tests sit next to the file they test, as `*.test.ts` or `*.test.tsx`.

## How a ball is bowled

1. If the last ball ended the match, start the next one. One transaction sets the new loop and state and opens its 40 overs.
2. If this is the first ball of an over, lock that over.
3. Simulate the delivery and apply it with `applyBall`.
4. In one transaction: insert the ball, and move the match on only if its `loop` and `lastSeq` are still what this worker expects. Mark a finished over `completed` with its runs, and void the overs an early finish left unbowled.

If anything fails, the worker runs `recover()`. That reloads the match, replays the current loop's balls through `applyBall`, and repairs the stored state if it disagrees. A second worker by mistake writes nothing: the unique index on `seq` and the guarded update both stop it.

## Decisions

- **Roles come from the database on every request**, not from the token. A demoted admin loses access at once.
- **The unique index on `email` decides who gets an account**, so simultaneous signups cannot create two.
- **Login attempts are counted before the password check**, so parallel guesses cannot pass the limit. The count is in memory, so it resets on restart and is separate for each server.
- **Unknown emails still run a password check**, so response time does not reveal which emails exist.
- **MongoDB is a replica set even with one node**, because the worker needs transactions.
- **Balls are the truth and `matches.state` is a cache.** It is rebuilt from the balls whenever they disagree, or when the engine's `STATE_VERSION` changes.
- **The bowler picker looks ahead.** It never chooses a bowler who would leave the innings impossible to finish under the four-over and no-consecutive-overs rules.
