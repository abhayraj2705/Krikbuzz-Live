# Krikbuzz Live

A real-time cricket match centre with AI. The brief is in [docs/PROBLEM_STATEMENT.md](docs/PROBLEM_STATEMENT.md) and the design is in [Krikbuzz_Live_Implementation_Plan.md](Krikbuzz_Live_Implementation_Plan.md).

**Live:** the web app is at https://web-psi-three-66.vercel.app and the API at https://krikbuzz.140.238.245.54.sslip.io.

**Status:** every phase of the plan is built except voice Ask (phase 9), which was left out by choice: accounts and roles; three always-live matches with their feeds and scorecards; the WebSocket feed with replay; the live scoreboard and feed, which survive drops and airplane mode; predictions and a leaderboard; AI commentary and Ask the match; moderated fan chat; the deployment; the app opening offline on its last scorecard (phase 8); two hubs behind one address (phase 10); an AI-worded summary of each innings (phase 11); and wicket alerts by push notification (phase 12).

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

AI is optional. With no key, every ball gets a hand-written commentary line, Ask reads questions by keywords and chat is checked by word lists alone, so the whole app works. Put one key in `infra/.env`; keys are read only by the server and the worker, never by the browser.

| Setting | Model | Price per million tokens, in / out |
|---|---|---|
| `DEEPSEEK_API_KEY` | `deepseek-flash` from DeepSeek | $0.15 / $0.60 off-peak, twice that at peak |
| `OPENROUTER_API_KEY` | `deepseek/deepseek-v4.1-flash-1214` through OpenRouter | $0.034 / $0.46 |
| `OPENROUTER_MODEL=qwen/qwen3.7-flash` | a cheaper choice on OpenRouter | $0.03 / $0.13 |

Prices were checked in December 2026 and change often. The OpenRouter default is the same DeepSeek Flash model, pinned to one version so it cannot change under us, and cheaper there. A commentary call is about 300 tokens in and 30 out, so one line per ball for a whole day (about 35,000 balls) costs roughly $1 on OpenRouter and $2 to $4 on DeepSeek. `LIVE_DAILY_CAP` bounds it, and `COMMENTARY_MODE=bank` turns live commentary off. Reasoning is turned off on every call.

A moderation call is about 150 tokens in and 5 out, so even 20,000 chat messages a day (`MODERATION_DAILY_CAP`) cost a few cents.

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

### Wicket alerts

Make a key pair once with `node apps/worker/scripts/vapid-keys.mjs` and put both lines in `infra/.env`, with `VAPID_SUBJECT` set to your site's https address or a `mailto:` address. Keep the private key secret. Restart the worker and both hubs. Changing the keys later makes every browser subscribe again.

### Updating a running server

There are two API hubs, `server` and `server-2`. Restart them one at a time, so fans always have one to reconnect to:

```bash
docker compose -f infra/docker-compose.yml build server worker
docker compose -f infra/docker-compose.yml up -d --no-deps --wait server
docker compose -f infra/docker-compose.yml up -d --no-deps --wait server-2
docker compose -f infra/docker-compose.yml up -d --no-deps --wait worker   # only when the worker changed
```

After a change to `infra/Caddyfile`, reload Caddy: `docker compose -f infra/docker-compose.yml exec caddy caddy reload --config /etc/caddy/Caddyfile`.

### Web app on another host, such as Vercel

The app calls `/api` and `/ws` on its own origin unless it is built with `VITE_API_URL`.

1. On Vercel, set the project's root directory to `apps/web`, and add the environment variable `VITE_API_URL` with the API's address, such as `https://api.example.com`, with no trailing slash. Redeploy, since it is read at build time.
   `apps/web/vercel.json` sends every path to the app, so `/admin` opens on a reload or a shared link.
2. On the server, put the app's origin in `CORS_ORIGINS` in `infra/.env`, such as `https://your-app.vercel.app`, and restart the server. Other origins get no CORS headers. The WebSocket needs no setting.

## Assumptions

- Every match loops forever: 20 overs a side, a ball every 2.5 s (`TICK_MS`), about 10 minutes a match.
- `GET /balls` and replay keep only the last three matches (about 30 minutes). See [docs/API.md](docs/API.md).
- Commentary never contains numbers: the score is on screen beside it, and a line that cannot state a figure cannot state a wrong one. AI lines are marked "AI" in the feed.
- Ask answers questions about this match's data only. It does not predict results or answer general cricket questions.
- Ask is for signed-in fans, so each question counts against a person: 30 a minute. `ASK_DAILY_CAP` (20,000 by default) bounds Ask's AI calls per day across everyone, since accounts are free; past it, Ask reads questions by keywords until midnight UTC.
- Chat is read by anyone and posted by signed-in fans: 5 messages in any 10 seconds, then 429. A blocked message counts too, so the limit also caps how often one fan can make us call the AI. Messages are one line of up to 280 characters and expire after 24 hours.
- A message is checked by word lists first, then by the AI within 1.5 s. Abuse on the lists is blocked (422) even with the AI down. When the AI cannot answer in time, a message with a borderline word ("idiot", "kill") is turned away with "please rephrase", and anything else is posted and rechecked in the background; if the recheck flags it, it is retracted for everyone. Cricket phrases such as "death overs" and "killed that ball" pass without the AI. `MODERATION_DAILY_CAP` (20,000 by default) bounds the AI calls a day.
- Fans predict the runs in an over, not the next ball, because the brief's buckets are runs per over. The API accepts any over not yet started (`PREDICTION_WINDOW=any`); the app offers only the next one. `next` is the strict reading.
- "3 for the next one" means a neighbouring bucket on either side, so `6-10` neighbours both others.
- The leaderboard is per match, and shows the finished match until the next one scores its first over. Its winner is announced about 3 s after the last ball to everyone watching, and stays on the Leaderboard tab until the next match ends. Fans level on points and exact hits share the win.
- v1 does not simulate free hits, or byes and leg byes off a no-ball.

- Offline, the app opens on the last match list and scorecard it saw on that device, with when that was. It keeps no older balls, chat or leaderboard, since they change too fast to be worth showing old. The app can be installed to a phone's home screen.
- Passwords need at least 6 characters.
- Three matches are played at the same time: `demo`, `kol-del` and `blr-hyd`, listed in `FIXTURES` in `packages/cricket/src/teams.ts`. Each has its own feed, chat, predictions and leaderboard. For an admin, `simulate` on any of them answers "already running".
- Live AI commentary is written for `demo` only, so three matches cost no more than one. The others use the hand-written lines.
- Wicket alerts are for signed-in fans, one match at a time: they stop when the match ends, so an endless loop never becomes spam. They work in Chrome, Edge and Firefox, and on an iPhone once the app is added to the home screen (iOS 16.4 or later); elsewhere the toggle is hidden.
- When an innings ends, every match gets a summary of three highlights: the top batter, the best bowler and the costliest over. The figures come from the stored balls; the AI only rewords them, and a line that changes a figure keeps the plain template line.
- Admins get an admin page at `/admin`, linked from the header: match health, AI use against the daily caps, accounts, and chat moderation. The web app is the same for everyone else.
- Ten failed logins for one email within 5 minutes block that email until the 5 minutes end. That count is kept by each of the two hubs, so a guesser spread across both gets up to 20. Chat, cheer and Ask limits are shared in Redis.
- Two hubs run on one VM to show scale-out. They are not high availability: if the VM stops, both stop.
- The admin page's AI use and the daily caps are counted by each hub, so the AI calls a day can reach twice `ASK_DAILY_CAP` and `MODERATION_DAILY_CAP`, and the page shows the hub that answered.
