# Krikbuzz Live: Final Implementation Plan

Version 2.2, 22 December 2026. Version 2.2 checks the plan against `docs/PROBLEM_STATEMENT.md`, closes the gaps found, and chooses DeepSeek. Version 2.1 added test-driven development (section 13). Version 2 replaced plan v1 after a two-round design review covering realtime, data and AI/delivery. Section 14 records what changed and why.

**How to read this:** "Must" marks a rule that protects correctness or a tested requirement. Items marked *assumption* are our reading of something the problem statement leaves open.

---

## 1. Decisions at a glance

| Topic | Decision |
|---|---|
| Product | Mobile-first web app, installable as a PWA. No native app |
| Frontend | React, Vite, TypeScript, Tailwind, TanStack Query |
| Backend | Node.js, Express, TypeScript, Zod |
| Realtime | `ws` on `/ws`. Not Socket.IO, which uses its own protocol and would fail a plain WebSocket test |
| Database | MongoDB, single-node replica set on the VM (transactions need a replica set) |
| Pub/sub and rate limits | Redis container on the same VM |
| AI | DeepSeek `deepseek-flash`, thinking off, behind one adapter so it can be swapped |
| Hosting | One always-on VM in Mumbai, Docker Compose, Caddy for HTTPS |
| Origin | UI, `/api` and `/ws` on one domain |
| Ball interval | 2.5 s, absolute deadlines (`TICK_MS`) |
| Development method | Test-driven: a failing test comes before the code (section 13) |
| Match format | 20 overs a side, two innings, looping forever, about 10-11 minutes a loop |

**Core principle:** MongoDB is the truth. Redis is only a fast hint that something new exists. Losing a Redis message must never lose a ball.

---

## 2. Architecture

```
            React PWA
   scoreboard | feed | predict | leaderboard | chat | ask
                 |  HTTPS + WSS, one origin
               Caddy
                 |
        +--------+---------+
     API + Hub 1      API + Hub 2 (added in phase 10)
     REST, auth,      same image
     chat, ask,
     WS fan-out
        +--------+---------+
                 |
        Redis: pub/sub, rate limits
                 |
        Worker (exactly one)
        - simulator tick
        - over locking and prediction scoring
        - commentary, innings summary
                 |
        MongoDB (replica set, 1 node)
```

### Why these processes
- **The worker is separate from the API**, so deploying the API does not stop the match.
- **Exactly one worker** creates balls. A guarded write (section 5) makes an accidental second worker harmless.
- **No Kafka, Redis Streams, outbox, change streams or leader election.** The hub's 500 ms database check covers the same failure at far lower cost.
- Two hubs on one VM demonstrate scale-out. They are **not** high availability. Say so in the walkthrough.

### Repository

```
krikbuzz-live/
  apps/
    web/        React PWA
    server/     Express API + WebSocket hub
    worker/     simulator, scoring, AI jobs
  packages/
    cricket/    pure applyBall(), scoring rules, simulator logic
    store/      MongoDB collections, document types and indexes shared by server and worker
    contracts/  Zod schemas and types for REST and WS
    ai/         provider adapter, prompts, validators, line bank
  tests/          unit tests sit next to the code as *.test.ts
    integration/  worker, hub and predictions against real MongoDB and Redis
    contract/   runs against any TARGET_URL, including the live link
    load/       50-client test and failure tests
    e2e/        Playwright: phone size, offline, keyboard
    evals/      labelled Ask, moderation and commentary sets
  docs/         PROBLEM_STATEMENT.md, API.md, ARCHITECTURE.md
  README.md
  infra/        docker-compose.yml, Caddyfile, backup script
  .github/workflows/ci.yml
```

`applyBall(state, ball) -> newState` has no I/O. The worker, recovery and tests all use it, so scoring is defined once.

---

## 3. Data model

| Collection | Main fields |
|---|---|
| `users` | `email`, `passwordHash`, `name`, `role: fan\|admin` |
| `matches` | `_id` (string, such as `demo`), `teams`, `status`, `loop`, `lastSeq`, `state`, `stateVersion`, `loopStarts: [{loop, seq}]` for the retained loops |
| `balls` | see the ball JSON below, plus `expiresAt` |
| `overs` | `matchId`, `loop`, `innings`, `over`, `status`, `runs`, `lockedAt`, `endedAt`, `expiresAt` |
| `predictions` | over key, `userId`, `bucket`, `status`, `points`, `createdAt`, `expiresAt` |
| `messages` | `matchId`, `userId`, `name`, `text`, `status: visible\|retracted`, `createdAt`, `expiresAt` |
| `summaries` | `matchId`, `loop`, `innings`, `text`, `highlights[3]` |

- `matches.state` holds the full `applyBall` state: both innings' batting and bowling cards, fall of wickets, extras, boundaries, striker and bowler. It is written in the same transaction as the ball.
- Balls are the source of truth. `state` is a cache that can be rebuilt.
- To read one loop's balls, use the `seq` range from `loopStarts`, so the existing index covers it.

### Indexes

| Collection | Index |
|---|---|
| `users` | `{email:1}` unique |
| `balls` | `{matchId:1, seq:1}` unique |
| `overs` | `{matchId:1, loop:1, innings:1, over:1}` unique |
| `predictions` | `{matchId:1, loop:1, innings:1, over:1, userId:1}` unique |
| `predictions` | `{matchId:1, loop:1, userId:1}` |
| `messages` | `{matchId:1, _id:-1}` |
| `summaries` | `{matchId:1, loop:1, innings:1}` unique |
| `balls`, `overs`, `predictions`, `messages` | TTL on `{expiresAt:1}` |

### Over and prediction states

```
over:        open -> locked -> completed -> scored
             open -> void            (never bowled)
prediction:  pending -> accepted -> scored | void
```

### Ball JSON (identical in REST and WebSocket)

```json
{
  "type": "ball",
  "matchId": "demo",
  "seq": 5123,
  "loop": 21,
  "innings": 1,
  "over": 15,
  "overText": "14.4",
  "legal": true,
  "strikerId": "p4", "strikerName": "A. Rao",
  "nonStrikerId": "p6",
  "bowlerId": "q9", "bowlerName": "K. Iqbal",
  "runs": 1, "batRuns": 1, "extras": 0, "extraType": null,
  "shot": "drive", "zone": "cover", "length": "full",
  "wicket": null,
  "overRuns": 3, "overComplete": false, "inningsComplete": false, "matchComplete": false,
  "score": { "runs": 112, "wickets": 3, "legalBalls": 88,
             "overs": "14.4", "runRate": 7.64, "target": null },
  "commentary": "Rao leans into the drive and they jog a single.",
  "commentarySource": "bank",
  "createdAt": "2026-12-22T10:00:00.000Z"
}
```

- **Over numbering.** Fans see normal cricket notation: the first ball is `0.1`, the sixth is `0.6`, and the scoreboard then reads `1.0`. In the API, `over` counts overs from 1, so over 1 is balls `0.1` to `0.6`. Predictions use the same number.
- `overText` labels the delivery (`0.6`), while `score.overs` is the total bowled (`1.0`). A wide or no-ball has the same label as the ball that replaces it.
- `overRuns` is the team total for the over so far, extras included.
- Until phase 6, `commentary` is a plain template line and `commentarySource` is `template`.
- `runs` is the team total for the ball. `extraType` is `wide | noball | bye | legbye | null`.
- `wicket` is `{kind, playerOutId, bowlerCredited, newBatterId, strikerAfterId}` or `null`. `newBatterId` and `strikerAfterId` are `null` when the innings ends.
- Player names are invented. Do not use real players.

### Retention
- **Storage:** keep balls for 14 days. The estimate is about 20 MB a day, so roughly 300 MB.
- **Replay window:** the current loop plus the two before it (`RETAIN_LOOPS=3`), about 750 balls and 0.5 MB.
- Chat expires after 24 hours. Demo overs and predictions expire after 7 days.
- TTL applies only to demo data.

---

## 4. Scoring rules (write these as unit tests first)

| Event | Team runs | Legal ball | Batter | Bowler conceded |
|---|---|---|---|---|
| Normal | bat runs | yes | runs, ball faced | bat runs |
| Wide + runs run | all | no | nothing, no ball faced | all |
| No-ball | 1 + runs | no | bat runs, ball faced | 1 + bat runs |
| Bye or leg bye | runs | yes | 0, ball faced | 0 |
| Run out | completed runs | by delivery | as run | no wicket credit |

- Swap strike on an odd number of runs **physically run** (not the wide or no-ball penalty), and again at the end of an over.
- After **every** delivery, including wides, check for 10 wickets and for the target being reached.
- Run rate is `runs * 6 / legalBalls`, and 0 when no balls are bowled. Never divide by a number like `14.3`.
- After a wicket, `strikerAfterId` says who faces next, before any end-of-over swap. For a catch it is the new batter. For a run out the simulator chooses one of the two batters now in. This replaces the odd-run swap on that ball.
- A bowler bowls at most 4 overs and never two in a row. Only pick a bowler if the remaining overs can still be bowled legally. Otherwise one bowler can be left with the last two overs.
- Prediction totals use all team runs in the over, extras included.
- Simplification to document: v1 does not simulate free hits, or byes and leg byes off a no-ball.

---

## 5. Pipeline: ball

```
every TICK_MS against an absolute deadline, never overlapping:
  0. if the last ball ended the match: rollover()
  1. if this is the first ball of an over:
        await overs.updateOne({key, status:'open'},
                              {$set:{status:'locked', lockedAt}}, majority)
  2. ball = simulate(state);  next = applyBall(state, ball)
  3. attach a commentary line from the AI line bank (in memory, instant)
  4. transaction:
        insert ball with seq = n + 1
        matches.updateOne({_id, lastSeq: n}, {$set:{lastSeq: n+1, state: next}})
           -> matched 0: abort and recover()
        if the over or innings ended: this over -> completed, runs = total
        if the innings ended: its overs still open -> void
  5. after commit: state = next
  6. publish to Redis without awaiting it
```

**Rules**
- `seq` starts at 1 and **never resets**, even when the match loops.
- No LLM call or prediction scoring inside the tick.
- **No innings break.** The next innings starts on the next tick, or the "one ball every 3 seconds" rule fails.
- After a late tick, continue from now. Do not bowl a catch-up burst.
- Set ioredis `enableOfflineQueue: false` on the worker's publisher only, so a Redis outage cannot stall the match. The hub's subscriber keeps the default so that it can resubscribe.
- If 99th-percentile commit lateness exceeds 300 ms on the VM, drop `TICK_MS` to 2200.

- In step 1, an over that is already `locked` with no balls is fine: carry on. A missing over, or any other status, means `recover()`.
- In step 4, a duplicate `seq` or a write conflict is handled like "matched 0".
- Every publish needs a `.catch()`. Node exits on an unhandled rejection, so a Redis outage would otherwise kill the worker.

### Starting a match and rolling over
`rollover()` runs on first boot and on the tick after a match ends, just before the new match's first ball. It is one transaction, guarded by the current `loop` and `lastSeq`:
1. Set `loop` + 1, a fresh `state`, and append `{loop, seq: lastSeq + 1}` to `loopStarts`, keeping the last three. `lastSeq` does not change.
2. Create all 40 overs of the new loop as `open`, skipping any that exist.
3. Create over 1 of innings 1 for the loop after that, so its predictions can open during innings 2.

Without these documents every prediction would be refused. Running it on the next tick keeps the final score on screen for one full interval.

### Recovery
One `recover()` function runs on boot and after any failed or unclear commit:
1. Read `loop`, teams, `lastSeq` and `state` from the match.
2. Fold that loop's balls through `applyBall`. If it differs from `state`, use the folded result and repair the match.
3. Resume an over that is locked but has no balls yet.
4. Score any over that is `completed` but not `scored`, and void predictions on `void` overs.
5. Republish the last ball. Hubs ignore duplicates.

---

## 6. Pipeline: realtime and reconnect

### Hub: keep a gap-free head

```
boot:       load the ring (replay window) and head from MongoDB,
            THEN accept sockets
onRedis(b): if b.seq <= head      ignore
            if b.seq == head + 1  append(b)
            else                  sync()        // a message was lost
sync():     single-flight; if called while running, run once more
            read balls with seq > head in order; append while contiguous
every 500ms: sync()               // catches a lost LAST message
append(b):  ring.push(b); head = b.seq; pump every client
```

### Connection: one cursor handles replay, live and slow clients

```
pump(c):
  if c.busy return;  c.busy = true
  try:
    while c.open and c.cursor < head:
      if ws.bufferedAmount > 1 MB: retry in 250 ms, terminate after 10 s
      batch = up to 200 balls after c.cursor, from the ring
      for b in batch: ws.send(b.json); c.cursor = b.seq
  finally: c.busy = false
```

There is no separate replay buffer. A live ball only moves `head`, so a client cannot receive it before the balls it missed. No `await` may sit between the final loop check and `busy = false`, or a wake-up is lost.

### `since` rules

| `since` | Behaviour |
|---|---|
| Missing | Live only, from the current head |
| `0` | Everything in the replay window, no reset message |
| Inside the window | Every ball after it, in order, then live |
| Older than the window | `{"type":"reset","reason":"expired","oldestSeq":n}`, then **still** replay the whole window |
| Ahead of head | `sync()` first; if still ahead, `{"type":"reset","reason":"ahead","head":n}` and continue from head |
| Not a non-negative integer | HTTP 400, or WS close 1008 |

`GET /balls` uses the same window and adds `oldestSeq`, plus `truncated: true` when `since` has expired. **This is a known deviation:** the contract says "every ball after seq", and we return at most the last three matches, about 30 minutes. A normal reconnect is well inside that. State it in the README.

### Keeping connections healthy
- **Server:** ping every 25 s and terminate after a missed pong. Turn `perMessageDeflate` off. Serialise each ball once per hub.
- **Client:** reconnect after 8 s of silence, when the network returns, when the tab becomes visible, or when `seq != last + 1`. Use exponential backoff with random jitter.
- On `reset`, the client must set its last `seq` to `oldestSeq - 1` or `head`. Otherwise its own gap check reconnects forever.
- With no `since`, or `since=0`, the first ball received sets the client's starting `seq`. It may be 5000, and that is not a gap.
- On shutdown, close sockets with code 1012.
- Do not cap sockets per IP below 200. The 50 test clients may share one address.

### WebSocket messages
`ball`, `commentary`, `chat`, `chat_retracted`, `over_scored`, `innings_summary`, `reset`.

Only `ball` carries `seq`. Commentary uses `ballSeq`. After a reconnect, the client refetches the last 50 chat messages, the leaderboard and the last 20 balls.

Chat and `over_scored` have no `seq`, so a lost Redis message is not replayed. To cover that, the client refetches the leaderboard 3 s after each over ends and the last 50 chat messages every 30 s.

If Redis is down, rate limits fall back to an in-memory counter in each hub.

---

## 7. Pipeline: predictions

```
POST /api/matches/:id/predictions {innings, over, bucket, loop?}

bucket is "0-5", "6-10" or "11+"       anything else -> 400
insert {status:'pending'}              duplicate key -> 409 ALREADY_PREDICTED
re-read the over on the primary        not 'open'    -> delete own row, 409 OVER_LOCKED
update pending -> accepted             matched 1     -> 201
                                       matched 0     -> 503, safe to retry
```

The insert comes **before** the check, and the worker locks the over **before** generating its first ball. So every accepted prediction existed before the ball did. This needs no transaction, and fans never contend on one document.

- If a duplicate hits the user's own `pending` row older than 5 s, remove it and retry once. This covers a server crash mid-request.
- Only `accepted` rows are scored.
- Confirm and delete by the row's own `_id`, so a slow request cannot touch the row of a later retry.
- **Fans predict the over, not the next ball.** The statement requires it: the buckets are runs per over, and the tests post `{innings, over, bucket}`. A next-ball game would also leave under 2.5 s to choose.

### Which overs can be predicted
- The UI offers only `nextOver`, which `GET /api/matches` returns as `{loop, innings, over}`.
- The API accepts any over not yet started in the current loop (`PREDICTION_WINDOW=any`). *Assumption:* the statement says "next over", but this avoids rejecting a test that posts a later over. Set `next` for the strict reading.
- During innings 1, innings 2 over 1 is also open. During innings 2, over 1 of the next loop is open with an explicit `loop`. Without this, the first over after an early finish has no prediction window.
- A started over without `loop` returns 409. Never move it silently to the next loop.

### Scoring
Points are 10 for the right bucket, 3 for a neighbouring bucket, 0 otherwise. The order is `0-5`, `6-10`, `11+`, so `6-10` neighbours both others. *Assumption:* "the next one" means a neighbour on either side.

1. For each bucket, `updateMany` on `accepted` rows sets `points` and `status: scored`.
2. Mark the over `scored` **last**.
3. Sweep unfinished overs on boot and after each tick, outside the ball path. Re-run for overs whose `endedAt` is in the last 60 s, including `void` ones, to catch a late confirmation.
4. An over cut short is scored on its actual runs. An over never bowled is `void`.

Set points directly and never use `$inc`, so re-running cannot award points twice.

### Leaderboard
- Computed by aggregating predictions for one loop. `?loop=` reads an older one.
- By default it shows the finished match until the new match's first over is scored, then switches. Otherwise the final over's points would vanish 2.5 s after they were won. `loop` in the response says which match it is.
- Returns `{loop, leaderboard: [{rank, userId, name, points}], me}`, including fans on zero.
- Sorted by points, then exact hits, then user id. Cache for 2 s.

---

## 8. Pipeline: AI

### 8.0 Provider: DeepSeek

| Setting | Value |
|---|---|
| Base URL | `https://api.deepseek.com` (OpenAI-compatible) |
| Model | `deepseek-flash` for commentary, Ask, moderation and summaries |
| Thinking | **Must be disabled** on every call: `"thinking": {"type": "disabled"}`. It is on by default, adds delay and bills extra output |
| JSON | `response_format: {"type": "json_object"}` for Ask and moderation. The prompt must contain the word "json" and an example |
| Blank reply | JSON mode can return only spaces. Treat it as a failed call and use the fallback |
| Limits | 2,500 requests at once per account. Over that, HTTP 429 |
| Key | `DEEPSEEK_API_KEY` in the server environment only, never in the browser or the repo |

Before phase 6, measure real response times from the Mumbai VM. The 1.5 s moderation and 2.5 s Ask timeouts are targets, not tested figures.

### 8.1 Commentary for every ball
Two layers, so every ball always has a line:

1. **AI line bank.** Generate about 600 lines once with an LLM, keyed by outcome, shot, zone and match phase, with `{batter}` and `{bowler}` slots. The worker attaches one to every ball instantly.
2. **Live line.** The worker sends only the ball's data to the LLM. The result updates MongoDB, then goes out as `{"type":"commentary","ballSeq":n,"text":"...","source":"live"}`. Each hub updates its ring before broadcasting.

A live line always beats a bank line, whichever arrives first. If the live call fails or is late, the bank line stays.

**Validation:** reject live lines containing any digit or number word, except "four" or "six" when the batter hit exactly that. Also reject any unknown name, or an event that conflicts with the ball, such as "four" on a dot ball. The simulator generates `shot`, `zone` and `length`, so descriptions come from data.

**Budget at 34,560 balls a day** (token counts are estimates: 350 in, 50 out)

| Mode | Behaviour | Cost |
|---|---|---|
| Live, required for judging | One DeepSeek call per ball, daily cap of $8, then bank | About $2.85 a day off-peak, $3.70 on a weekday |
| Bank only | Bank for every ball, a few live lines for wickets | Close to $0 |

Peak prices are double. Peak hours are 06:30-09:30 and 11:30-15:30 IST, Monday to Friday, except Chinese public holidays.

Bank-only mode is a risk: the statement asks for a line "generated from the ball data", and bank lines are written in advance. Turn live mode on when submitting, leave it on until judging ends, and state the mode in the README.

### 8.2 Ask the match
**The LLM never writes a number or a player's name.** It only chooses what to look up.

```
question -> LLM returns up to 3 {intent, params}, validated by Zod
         -> server reads the match document; S = lastSeq, L = loop
         -> server computes the result; ball queries use loop = L, seq <= S
         -> server renders the answer from a template
         -> {answer, refused, reason?, asOfSeq, asOfOver}
```

**Intents:** `score`, `run_rate`, `chase`, `top_scorer`, `batter_stats`, `best_bowler`, `bowler_stats`, `last_wicket`, `fall_of_wickets`, `boundaries`, `extras`, `at_crease`, `over_summary`, `recent_balls`.

- The LLM handles odd phrasing, Hindi or Hinglish, and multi-part questions. Answers are in English in v1.
- If the LLM takes over 2.5 s or fails, a keyword router handles the common intents.
- Refusals return HTTP 200 with `refused: true` and a reason: `unsupported`, `unknown_player` or `unavailable`.
- For a mixed question, answer the supported parts and name the rest.
- "Top scorer" and "best bowler" cover the whole match unless the question names an innings, and the answer says which innings. Before the first ball, say that the match has not started.
- Limit to 30 questions a minute per user. A lower limit could reject the evaluators' test script. Each question stands alone, with no follow-up memory.

**Why not just check that numbers exist in the data?** If Rohan has 45 (30) and Kabir has 30 (45), the wrong claim "Kabir top-scored with 45" passes that check.

### 8.3 Chat moderation

Order: auth, rate limit, word list, LLM, save, broadcast.

| Case | Result |
|---|---|
| Sixth message within 10 s | 429 |
| Abuse on the word list | 422, even if the LLM is down |
| LLM flags it | 422 |
| LLM clears it | 201 |
| LLM timeout (1.5 s), message on the borderline list | 422, "couldn't be checked, please rephrase" |
| LLM timeout, anything else | 201, recheck later, retract if flagged |

- Match whole words after normalising. Substring matching would block "Gandhi" and "chutney".
- Allow cricket phrases such as "killed that ball" and "death overs".
- Pass the message as quoted data and accept only a fixed set of outputs, so a message cannot instruct the moderator.
- DeepSeek's limit is shared by the whole account, so cap commentary calls in our own code. Commentary must never crowd out moderation or Ask.

### 8.4 Innings summary (G2)
The server picks the three highlights from stored data. The LLM only phrases them, with a template fallback. It runs in the background.

---

## 9. API contract

| Endpoint | Auth | Success | Errors |
|---|---|---|---|
| `GET /api/health` | none | 200 `{"status":"ok"}` | |
| `POST /api/auth/signup` | none | 201 `{token, user}` | 400, 409 email taken |
| `POST /api/auth/login` | none | 200 `{token, user}` | 400, 401, 429 |
| `GET /api/matches` | none | 200 `{matches:[...]}` with score, `lastSeq`, `nextOver` | |
| `GET /api/matches/:id/balls?since=` | none | 200 `{balls, oldestSeq, truncated?}` | 400, 404 |
| `POST /api/matches/:id/predictions` | fan | 201 | 400, 401, 404, 409, 503 |
| `GET /api/matches/:id/leaderboard` | optional | 200 | 404 |
| `POST /api/matches/:id/chat` | fan | 201 | 400, 401, 404, 422, 429 |
| `POST /api/matches/:id/ask` | fan | 200 `{answer, ...}` | 400, 401, 404, 429 |
| `POST /api/matches/:id/simulate` | admin | 200 | 401 no token, 403 fan, 404 |
| `WS /ws?matchId=&since=` | none | stream | 1008 bad input |

Extra read endpoints for the UI: `GET /api/matches/:id/scorecard`, `GET /api/matches/:id/chat` and `GET /api/matches/:id/predictions/me`.

Every error has the same shape: `{"error": {"code": "OVER_LOCKED", "message": "..."}}`.

*Assumptions:* the statement gives few status codes, does not say whether overs start at 0 or 1, and does not define the `simulate` body. `demo` is the only match in v1. For an admin, `simulate` on `demo` returns 200 "already running" and never pauses or resets it. Any other id returns 404.

### Security
- Hash passwords with argon2id or bcrypt. JWTs expire after 24 hours, and the secret comes from the environment.
- Ignore any `role` sent at signup. Create the admin with a seed script.
- Check roles on the server from the database for admin actions.
- Validate every body with Zod and cap body sizes. React escapes chat text; never render it as HTML.
- Throttle failed logins per email. Avoid a tight signup limit per IP, because tests may create many users from one address.
- Share admin access with evaluators privately. Never commit it.
- MongoDB and Redis have passwords and no public ports.

---

## 10. Frontend

**One match screen:** sticky scoreboard on top, then tabs for Feed, Predict, Leaderboard, Chat and Ask. Wider screens show the feed and a side panel together.

| State | Behaviour |
|---|---|
| Loading | Skeletons shaped like the content |
| Reconnecting | Small banner; keep showing the last score |
| Offline | Last scorecard with a "last updated" time |
| Empty | Explain what to do, such as "Predict the next over to get on the board" |
| Error | Plain message and a retry button |

- **Prediction card:** three large buttons, a live "locks in" indicator, then the locked choice and points won. The window is about 15 s, so it must take one tap.
- **Feed:** do not auto-scroll once the user scrolls up. Show a "new balls" button. Render only the current match.
- **Screen readers:** the feed must not be a live region, as an announcement every 2.5 s is unusable. Use one polite status line for wickets and over ends, with an "announce every ball" option.
- Full keyboard access, visible focus, 44 px touch targets, AA contrast, reduced-motion support.

---

## 11. Deployment

Containers: `caddy`, `server`, `worker`, `mongo`, `redis`. Phase 10 adds a second `server`.

- MongoDB: a replica set with passwords also needs a keyfile with restricted permissions, and `rs.initiate` run once. Script both.
- MongoDB: named volume, `restart: always`, replica host set to the Compose service name, capped cache, nightly `mongodump` copied off the VM.
- Restart the worker only when its code changes. Run compiled JavaScript so it starts quickly.
- Restart hubs one at a time.
- Atlas M0 is fine for development. For the live link, a burst of predictions could hit its operation limit and delay a ball.
- Add an uptime check on `/api/health` and an alert when the newest ball is over 10 s old.

**Ruled out:** Render's free tier sleeps after 15 idle minutes. Upstash's free tier allows 500,000 commands a month, and balls alone need about 1.04 million.

**CI on every push:** type check, lint, unit and property tests, integration and contract tests against Docker Compose, build. A failing test blocks the merge and the deploy. After a deploy, run contract tests against the live URL.

---

## 12. Build order

Do not start a phase until the previous exit test passes. Begin each phase by writing its exit test and watching it fail, then work through the "write first" list in section 13.

| # | Build | Exit test |
|---|---|---|
| 1 | Repo, Compose, CI, health, auth, roles | Contract tests pass on the local Compose stack; a fan gets 403 on `simulate` |
| 2 | Cricket engine, simulator, rollover, recovery; `GET` matches, balls and scorecard | Every row in section 4 passes; folded balls equal stored state; killing the worker loses nothing |
| 3 | Redis, one hub, replay | 50 clients on the local stack get every ball within 1 s; forced reconnects show no gaps or duplicates |
| 4 | Scoreboard and feed UI | Works on a phone through airplane mode; all states and keyboard checked |
| 5 | Predictions, leaderboard | Late and duplicate attempts get 409; 10/3/0 correct; scoring twice changes nothing |
| 6 | AI adapter, line bank, live commentary, Ask | Every ball has a line; Ask test set passes; feed runs with the AI key removed |
| 7 | Chat, moderation | Sixth message gets 429; labelled moderation set passes |
| D | **Deploy** to the Mumbai VM with HTTPS | Every contract test and the 50-client test pass on the live URL |
| | **Cut line: submit-ready. Finish the docs, turn live commentary on and rehearse the walkthrough here** | |
| 8 | Bonus: offline scorecard | Opens in airplane mode |
| 9 | Bonus: voice Ask | Works on a real phone, with a text fallback |
| 10 | G1: second hub | Clients on both hubs receive identical `seq` lists |
| 11 | G2: innings summary | Three highlights that match stored data |
| 12 | Bonus: wicket push | Works on a real phone |

- **Docs are graded:** `README.md` (setup, live link, assumptions, known deviations, commentary mode), `docs/API.md` and `docs/ARCHITECTURE.md`. Update them in the phase that changes them.
- **Commits are graded:** small commits from day one, one behaviour each, with its test.
- **Why voice comes before G1 and G2:** bonuses carry points and G1 and G2 have no line in the rubric. A second hub also puts the 20-point realtime area at risk.
- **Deployment comes after phase 7**, by the owner's choice. Every exit test before it runs on the local Compose stack. Bonuses only score when they work live, so redeploy after each phase from 8 on. Deploying late leaves less time to fix server-only problems, such as HTTPS, WebSocket proxying and real network delay. Leave at least two days for it.
- **Short deadline:** finish 1-7, deploy, then phase 8. Offline is the cheapest bonus, and the rubric gives up to 30 points for bonuses working live.
- **Voice** needs a text fallback, because browser support is partial.
- **Push** subscriptions should expire after one match, or an endless match becomes spam.

### Where the points come from

| Rubric area | Points | Phase |
|---|---|---|
| Auth and roles | 10 | 1 |
| Live feed and data model | 12 | 2 |
| Realtime | 20 | 3 |
| Predictions and leaderboard | 15 | 5 |
| Fan chat | 10 | 7 |
| AI features | 18 | 6 |
| Engineering | 15 | all, especially 1 and 4 |
| Bonus | up to 30 | 8, 9 and 12 |

---

## 13. Test-driven development and test plan

### The working loop

1. **Red:** write one small test for the next behaviour. Run it and check that it fails for the expected reason, not because of a typo or a missing import.
2. **Green:** write the least code that makes it pass.
3. **Refactor:** clean up with every test still passing.

There are two levels. The phase's exit test in section 12 is the outer test and stays red while the phase is being built. The unit and integration tests are the inner loop.

**Rules**
- No production behaviour without a test that failed first.
- A bug fix starts with a test that reproduces the bug.
- Never weaken, skip or delete a test to get to green. If the expected result was wrong, change the rule in this plan first.
- Test what callers can see: returned state, stored documents, HTTP responses and socket messages. Do not test private functions.
- Commit the test with its code, or just before it on a branch. `main` is always green.

### Design the code so it can be tested

| Dependency | How it is passed in | In tests |
|---|---|---|
| Time | A `clock` with `now()` and `sleep()` | Fake clock, so a full match runs in milliseconds |
| Randomness | A seeded random generator given to `simulate()` | Fixed seed; print the seed on failure |
| LLM | The adapter in `packages/ai` | A fake that can answer, time out, fail or return bad output |
| Redis publish | A `publisher` interface | A fake that drops, repeats or reorders messages |
| MongoDB | A real connection, never a mock | A one-node replica set in Docker, with a fresh database per test file |

MongoDB is not mocked because the plan relies on its transactions, unique indexes and guarded updates. A mock would pass while the real thing failed.

**Tools:** Vitest for unit and integration tests, fast-check for property tests, React Testing Library for components, Playwright for end-to-end tests, and `fetch` with `ws` for contract tests.

### Tests to write first, by phase

| Phase | Write these failing tests first, in this order |
|---|---|
| 1 | Health returns 200; signup returns 201, then 409 for the same email; a `role` sent at signup is ignored; wrong password gives 401; `simulate` gives 401 with no token and 403 for a fan |
| 2 | One test per row of the section 4 table; strike swaps on odd runs and at the end of an over; tenth wicket ends the innings; target reached on a wide ends the match; run rate is 0 at zero balls; folded balls equal stored state; a stale `lastSeq` writes nothing; labels run `0.1` to `0.6`, then the score reads `1.0`; the bowler picker never gets stuck over 10,000 simulated innings; rollover creates 40 open overs and an early finish voids the rest; `recover()` after a kill at each pipeline step |
| 3 | One test per row of the `since` table; a dropped message is recovered by `sync()`, including a lost last message; a duplicate is ignored; a ball arriving during replay is delivered once and in order; a slow client is terminated |
| 4 | Each state in the section 10 table renders; a `seq` gap triggers a reconnect; neither `reset` nor `since=0` with a first `seq` of 5000 causes a reconnect loop; the feed does not auto-scroll once the user has scrolled up |
| 5 | Exact, neighbouring and other buckets give 10, 3 and 0; a duplicate gives 409; a locked over gives 409; 20 identical requests give one 201; a request paused on either side of the lock is never accepted late; scoring twice changes nothing; an unbowled over is `void`; a retry after `OVER_LOCKED` gets `OVER_LOCKED` again; the final over's points stay on the leaderboard after rollover |
| 6 | Every outcome has a bank line; the validator rejects digits, unknown names and conflicting events, and allows "four" on a real four but not on a dot ball; a blank DeepSeek reply uses the fallback; every request has thinking disabled; a late or failed live call keeps the bank line; each of the 14 intents returns the stored numbers; an unknown player is refused; an LLM timeout uses the keyword router |
| 7 | The sixth message in 10 s gives 429; a listed word gives 422 with the LLM down; "Gandhi" and "death overs" pass; both timeout rows in section 8.3; a flagged recheck sends `chat_retracted` |
| 8 | With the network off, the last scorecard opens with its "last updated" time |
| 9 | Voice falls back to text when unsupported |
| 10 | Clients on two hubs receive identical `seq` lists; stopping one hub loses no balls after reconnect |
| 11 | The three highlights match stored data; a failed LLM call uses the template |
| 12 | A wicket sends one push; an expired subscription sends none |

### Example: the first cycle in the cricket engine

```ts
// packages/cricket/applyBall.test.ts   (red: applyBall does not exist yet)
it('adds a wide to the total without using up a legal ball', () => {
  const before = stateWith({ runs: 10, legalBalls: 7 });
  const after = applyBall(before, wide({ runs: 1 }));

  expect(after.score.runs).toBe(11);
  expect(after.score.legalBalls).toBe(7);
  expect(after.strikerId).toBe(before.strikerId); // the penalty is not a run
});
```

Write just enough of `applyBall` to pass, refactor, then add the next case: a wide with one run taken, which gives two team runs and swaps the strike.

### Where strict test-first does not fit
- **LLM output** varies, so score it with the labelled Ask and moderation sets. Write the labels and pass marks before the prompts. Everything around the LLM (validation, timeouts, fallbacks) is strict TDD with the fake adapter.
- **Visual styling** is checked by eye and on a real phone. Behaviour and accessibility are still tested first.
- **Compose, Caddy and the VM** are covered by contract tests against the deployed URL.
- **Spikes** to learn a library are fine without tests. Throw the spike away, then build it test-first.

### Done means
- Every new behaviour has a test that was seen to fail, and the full suite passes in CI.
- `packages/cricket` has at least 95% branch coverage. There is no target elsewhere, because it rewards weak tests.
- No skipped tests and no real sleeps in unit tests. Unit tests finish in under 10 s, so they can run on every save.
- CI never calls a paid LLM. Evals against the real model run by hand before a prompt or model change ships.

### Test coverage by type

| Type | What it proves |
|---|---|
| Unit | Scoring table, strike rotation, all out, chase won on a wide, run rate at zero balls |
| Property | Folding any simulated match equals its stored state |
| Contract | Every endpoint, status code and `since` rule |
| Concurrency | 20 identical predictions at once give one 201; predictions fired around the lock are never accepted late |
| Load | 50 clients for 5 minutes, commit-to-receive under 1 s |
| Failure | Drop every fifth publish; restart Redis, hub and worker in turn; check for gaps |
| Ask | About 40 questions: supported, Hinglish, multi-part, unknown player, unanswerable, prompt injection |
| Moderation | About 60 messages: English, Hinglish, cricket phrases, innocent lookalikes, injection |

**Already checked, as a logic model only:** the prediction protocol had no violations across 140 orderings of the request, the worker and a crash. The replay algorithm gave 10,000 simulated clients every ball exactly once and in order, with messages dropped, duplicated and reordered. Neither replaces testing the real code with MongoDB and Redis. Port both models into the phase 3 and phase 5 tests.

---

## 14. What the design review changed

| Problem in v1 | Resolution |
|---|---|
| A ball lost in Redis was lost to connected fans for good | Hub tracks a contiguous head and checks MongoDB every 500 ms |
| A `since` ahead of the server silently blocked all future balls | `reset` message and explicit `since` rules |
| `since=0` had no limit; 11 MB or more per client after one day | Replay window of three loops |
| Every prediction wrote the same `overs` document | Insert, re-check, confirm; no transaction |
| Scoring after a crash could pay twice or miss fans | Direct `$set`, over marked `scored` last, sweep |
| First over of an innings could have no prediction window | Next innings and next loop open early |
| Commentary only while fans were connected | Every ball has a line, always |
| Number checking let wrong answers through | LLM picks the lookup; the server writes the answer |
| Groq quota was out of date (1,000 requests a day) | Its page now shows 100 a day; line bank plus paid live mode |
| Moderation built before the AI adapter it needs | Phases reordered; CI moved to phase 1 |

### What version 2.2 changed

| Problem | Resolution |
|---|---|
| Nothing created `overs`, so every prediction would be refused | `rollover()` creates them |
| Moving to the next match was not specified | One guarded transaction, section 5 |
| A client using `since=0` could reconnect forever | First ball sets the starting `seq` |
| A Redis outage could crash the worker | `.catch()` on every publish |
| The commentary filter rejected real fours and sixes | Allowed when they match the ball |
| Final-over points vanished from the leaderboard | Finished match stays until the next first over is scored |
| Ask allowed only 5 questions a minute | 30 |
| Provider not chosen | DeepSeek |

### Where the reviewers disagreed

| Question | Options | Ruling |
|---|---|---|
| Ball interval | 2.0 s or 2.5 s | **2.5 s.** Local MongoDB removes most of the delay risk, and fans get longer to predict. Measured fallback of 2.2 s |
| When to lock an over | After the previous over, inside the first ball's transaction, or just before the first ball | **Just before the first ball.** It gives the longest fair window and a simple guarantee |
| Replay window | 3 or 6 loops | **3 loops.** Half the replay size. Storage is separate at 14 days, so "every delivery stored" still holds |
| Second hub | Phase 3 or after the bonuses | **Phase 10.** Redis goes in at phase 3, so adding a hub needs no hub rewrite |
| Database host | Atlas M0 or the VM | **VM.** The VM is already a single point of failure, and M0 adds a throttle |

---

## 15. Walkthrough answers

**How does a reconnecting fan get missed balls?**
The client sends its last `seq`. The server keeps one cursor per connection and sends everything after it, in order. Live balls only move the head, so they cannot overtake missed ones. MongoDB backs this up if Redis drops a message.

**How do you stop the AI inventing stats?**
For questions, the LLM only picks from 14 lookups. The server computes the numbers and writes the sentence. For commentary, the LLM sees one ball's data and its line is rejected if it contains numbers, unknown names or a conflicting event.

**What breaks first at 100,000 fans?**
Probably chat. If 1% send one message every 10 seconds, that is 100 messages to 100,000 people, or 10 million sends a second. Split chat into rooms and batch it. Balls need about 40,000 sends a second, so more hubs and then a managed edge can handle them. Next come reconnect storms after a deploy, eased by in-memory replay and random retry delays.

**How did you use TDD?**
Each phase began with a failing exit test, and each rule with a failing unit test. Show the scoring table as tests, then the test that replays any simulated match and compares it with the stored state. Time, randomness and the LLM are passed in, so a full match can be tested in milliseconds.

---

## 16. Open items for the owner

1. **Deadline.** It decides whether phases 8-12 happen.
2. **Budget** for a small VM and about $3-4 a day of DeepSeek commentary during judging, plus a little for Ask and moderation. Fund the account beforehand.
3. **Ask the organisers, if possible:** is `over` in the predictions body counted from 0 or 1 (we use 1), does a prediction for a later over count as valid, and is a replay window acceptable for `since=0`?
4. **Create the DeepSeek key** and measure response times from the VM before phase 6.

### Sources for outside facts
- Groq limits: https://console.groq.com/docs/rate-limits (the page does not clearly say which plan its table describes)
- DeepSeek prices: https://api-docs.deepseek.com/quick_start/pricing (checked 22 December 2026: `deepseek-flash` off-peak is $0.15 per million input tokens and $0.60 output)
- DeepSeek limits: https://api-docs.deepseek.com/quick_start/rate_limit
- DeepSeek thinking and JSON modes: https://api-docs.deepseek.com/guides/thinking_mode and https://api-docs.deepseek.com/guides/json_mode
- Render free tier: https://render.com/articles/do-render-apps-sleep-or-have-cold-starts
- Upstash free tier: https://upstash.com/pricing/redis
- Atlas M0 limits: https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/
- Speech recognition support: https://caniuse.com/speech-recognition
