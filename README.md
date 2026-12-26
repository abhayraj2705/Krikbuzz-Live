# Krikbuzz Live

A real-time cricket match centre with AI. The brief is in [docs/PROBLEM_STATEMENT.md](docs/PROBLEM_STATEMENT.md) and the design is in [Krikbuzz_Live_Implementation_Plan.md](Krikbuzz_Live_Implementation_Plan.md).

**Status:** phases 1 to 6 of 12 are done: accounts and roles; the always-live demo match with its ball feed and scorecard; the WebSocket feed with replay on reconnect; the web app's live scoreboard and ball-by-ball feed, which survive drops and airplane mode; predictions with a live leaderboard; and AI commentary and Ask the match. Deployment comes after phase 7, so there is no live link yet.

## Develop

Needs Node 22.13 or later, pnpm 9 and Docker.

```bash
pnpm install
pnpm db:up          # throwaway MongoDB on port 27018 and Redis on 6380
pnpm test           # unit and integration tests
pnpm test:coverage  # unit tests, with the 95% branch target for the scoring engine
pnpm dev:web        # the web app on http://localhost:5173, using the Compose stack for /api
pnpm typecheck
pnpm lint
```

## Run the full stack

1. Copy `infra/.env.example` to `infra/.env` and fill in the four secrets.
2. Start it: `docker compose -f infra/docker-compose.yml up -d --build --wait`
3. Create the admin. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your shell, then run:

   ```bash
   docker compose -f infra/docker-compose.yml exec -T -e ADMIN_EMAIL -e ADMIN_PASSWORD server node dist/scripts/seed-admin.js
   ```

4. With the same two variables and `TARGET_URL` set (for example `http://localhost`), run `pnpm test:contract`.

On Windows, if the build asks for `--allow=fs.read`, open the folder with a capital drive letter (`C:\`, not `c:\`).

## AI

AI is optional. With no key, every ball gets a hand-written commentary line and Ask reads questions by keywords, so the whole app works. Put one key in `infra/.env`; keys are read only by the server and the worker, never by the browser.

| Setting | Model | Price per million tokens, in / out |
|---|---|---|
| `DEEPSEEK_API_KEY` | `deepseek-flash` from DeepSeek | $0.15 / $0.60 off-peak, twice that at peak |
| `OPENROUTER_API_KEY` | `deepseek/deepseek-v4.1-flash-1214` through OpenRouter | $0.034 / $0.46 |
| `OPENROUTER_MODEL=qwen/qwen3.7-flash` | a cheaper choice on OpenRouter | $0.03 / $0.13 |

Prices were checked in December 2026 and change often. The OpenRouter default is the same DeepSeek Flash model, pinned to one version so it cannot change under us, and cheaper there. A commentary call is about 300 tokens in and 30 out, so one line per ball for a whole day (about 35,000 balls) costs roughly $1 on OpenRouter and $2 to $4 on DeepSeek. `LIVE_DAILY_CAP` bounds it, and `COMMENTARY_MODE=bank` turns live commentary off. Reasoning is turned off on every call.

If both keys are set, DeepSeek is used unless `AI_PROVIDER=openrouter`. `AI_PROVIDER=none` turns AI off. The worker logs which provider and model it uses at start-up.

## Load test

With the stack running, this connects 50 clients for 60 s and checks that every client gets every ball within 1 s, with no gaps or repeats. A third number makes each client reconnect about that often.

```bash
TARGET_URL=http://localhost:8080 node --experimental-strip-types tests/load/fanout.ts 50 60
```

## Deploy

On a Linux server with Docker, and a domain pointing at it with ports 80 and 443 open:

1. Clone the repo and create `infra/.env` as above, with `SITE_ADDRESS` set to the domain. Caddy then gets an HTTPS certificate by itself.
2. Follow steps 2 and 3 above.
3. From your own machine, run the contract tests with `TARGET_URL=https://your-domain`.

MongoDB has no public port.

## Assumptions

- The demo match loops forever: 20 overs a side, a ball every 2.5 s (`TICK_MS`), about 10 minutes a match.
- `GET /balls` and replay keep only the last three matches (about 30 minutes). See [docs/API.md](docs/API.md).
- Commentary never contains numbers: the score is on screen beside it, and a line that cannot state a figure cannot state a wrong one. AI lines are marked "AI" in the feed.
- Ask answers questions about this match's data only. It does not predict results or answer general cricket questions.
- Ask is for signed-in fans, so each question counts against a person: 30 a minute. `ASK_DAILY_CAP` (20,000 by default) bounds Ask's AI calls per day across everyone, since accounts are free; past it, Ask reads questions by keywords until midnight UTC.
- Fans predict the runs in an over, not the next ball, because the brief's buckets are runs per over. The API accepts any over not yet started (`PREDICTION_WINDOW=any`); the app offers only the next one. `next` is the strict reading.
- "3 for the next one" means a neighbouring bucket on either side, so `6-10` neighbours both others.
- The leaderboard is per match, and shows the finished match until the next one scores its first over.
- v1 does not simulate free hits, or byes and leg byes off a no-ball.

- Passwords need at least 6 characters.
- `demo` is the only match. For an admin, `simulate` on it answers "already running".
- Ten failed logins for one email within 5 minutes block that email until the 5 minutes end.
