# Architecture

What exists today. The full design is in the [implementation plan](../Krikbuzz_Live_Implementation_Plan.md).

```
                                  +-> server   (Express + WebSocket hub) -+
client -> Caddy (HTTPS) ----------+                                       +<--> Redis pub/sub, rate limits <--- worker (one only)
          round robin             +-> server-2 (the same image)         -+                                       |
                                                   |                                                             |
                                                   +-------------------------> MongoDB <-------------------------+
```

- `packages/cricket`: the scoring engine and simulator. No I/O. `applyBall(state, delivery)` is the one definition of scoring, used by the worker, recovery and the tests.
- `packages/store`: MongoDB collections, document types and indexes.
- `packages/contracts`: request schemas and types shared with clients.
- `packages/ai`: the LLM client for DeepSeek and OpenRouter, the commentary line bank and checks, and Ask. No database access.
- `apps/server`: the REST API. `createApp({db, jwtSecret, now})` takes everything it depends on, so tests control the clock and the database.
- `apps/worker`: plays every fixture at once. Each match has its own `MatchWorker`, scorer and tick loop, and bowls a ball every 2.5 s against absolute deadlines, spread out so they never all bowl together.
- `tests/integration`: the apps against a real MongoDB. `tests/contract`: any running deployment, over HTTP.

## Backend layout

The server is split by feature. Inside each feature, routes handle HTTP, services hold the logic, and repositories own the database. Every part receives what it needs as arguments, so tests can pass in a real database and a fake clock.

```
apps/server/src/
  main.ts                 start-up and graceful shutdown
  app.ts                  builds the Express app and wires the parts together
  config/env.ts           reads and checks environment variables
  db/connect.ts           connects to MongoDB and creates indexes
  common/                 HttpError, request validation, and fixed and sliding per-key rate limits
  middleware/
    auth.ts               requireUser, optionalUser and requireAdmin
    error-handler.ts      the JSON error reply, and 404 for unknown routes
  realtime/
    gateway.ts            WebSocket upgrades on /ws, ping and shutdown
    match-hub.ts          one match's gap-free head and per-client cursors
    ball-ring.ts          the replay window in memory
    ball-source.ts        reads balls from MongoDB
    redis-subscriber.ts   passes Redis messages to the hubs
  modules/
    health/               GET /api/health
    auth/                 signup and login routes, AuthService, TokenService, LoginThrottle
    users/                the user model and UserRepository
    matches/              match, ball and scorecard routes, MatchService, query schemas
    predictions/          prediction and leaderboard routes, PredictionService, LeaderboardService
    ask/                  POST /ask, AskService
    chat/                 GET and POST /chat, ChatService, and the rechecker for messages the AI could not read in time
    admin/                the admin overview, the admin chat list and removing a message; all behind requireAdmin
  scripts/seed-admin.ts   creates or resets the admin

apps/worker/src/
  main.ts                 start-up and graceful shutdown
  config/env.ts           reads and checks environment variables
  match/match-worker.ts   bowls, rolls over and recovers the match
  scheduler/tick-loop.ts  runs the worker on absolute deadlines
  publish/redis-publisher.ts  announces stored balls on Redis
  predictions/over-scorer.ts  scores predictions once their over is bowled
  commentary/live-commentary.ts  swaps a ball's bank line for a checked AI line

packages/ai/src/
  llm.ts                  one client for DeepSeek and OpenRouter, reasoning off, with a timeout
  commentary/bank.ts      hand-written lines for each kind of ball
  commentary/validate.ts  checks an AI line against the ball it describes
  commentary/live.ts      the commentary prompt, with in-flight and daily caps
  ask/                    the 14 lookups, the keyword router, the answer templates and the asker
  moderation/words.ts     the abuse, borderline and cricket-phrase lists, and whole-word matching after normalising
  moderation/moderate.ts  the moderator: word lists, then the AI in JSON mode, with a daily cap
  moderation/moderation-set.ts  the labelled set of 68 messages the word lists must get right
```

## Frontend layout

The web app is React, Vite, Tailwind and TanStack Query. It is split by feature, the same way as the server: a feature owns its API calls, hooks and components, and `shared/` holds what several features use.

```
apps/web/src/
  main.tsx                entry point
  app/
    App.tsx               the app: providers, and which page the path means
    providers.tsx         the query client and auth
  features/
    matches/
      api.ts              fetchMatches, useMatch and useScorecard
      MatchesScreen.tsx   the home page: a card for every live match
      MatchSwitcher.tsx   the other matches with their scores, above the scoreboard
      match-text.ts       the state of play in words, from the match list alone
      MatchScreen.tsx     scoreboard card on top, with its celebrations; tabs on a phone, side panel when wide; refreshes picks after each over and the scorecard after each wicket, over and innings
      Scoreboard.tsx      the ground's board: both sides, the total on number plates, the chase and rates, the batters and bowler, and this over
      live-crease.ts      the batters and bowler as of the newest ball: the scorecard plus the live balls since it
    celebrations/
      moments.ts          which ball is a six, four, wicket or win, and who won
      Celebration.tsx     a solid panel wiping across the board for a six, four or wicket, and a full-page result with fireworks for a win; loaded on demand, hidden from screen readers
      fireworks.ts        the six's burst and the win's fireworks with canvas-confetti, in the board's colours, skipped for reduced motion
    feed/
      useLiveFeed.ts      the WebSocket feed as React state
      feed-state.ts       which balls to keep, ball labels, what to announce, and which ball arrived live (freshSeq)
      Feed.tsx            ball by ball, set like a scorebook; follows new balls only while at the bottom; marks AI lines
      BallBadge.tsx       the plate for a ball: red for a wicket, gold filled for a six and outlined for a four
      ConnectionBanner.tsx  reconnecting and offline lines
      Announcer.tsx       the one screen reader status line
    auth/
      AccountMenu.tsx     the fan's name, log out, and for an admin the link between the match and the admin page
      AuthProvider.tsx    the logged-in fan and token, kept in localStorage
      AuthForm.tsx        log in or sign up
      useSignOutOn401.ts  signs out when the API no longer accepts the token
    ask/
      AskPanel.tsx        a question box, suggested questions, and answers stamped with their over
      api.ts              the ask mutation
    admin/
      AdminScreen.tsx     /admin: is the match running, AI use against the daily caps, accounts, and the chat to moderate; a login form for visitors and a plain refusal for fans
      api.ts              the overview and chat queries, and the retract and simulate mutations
    chat/
      notes.ts            the wickets, sixes and innings ends set among the messages, and the one-tap replies that fit them
      Cheers.tsx          the cheer buttons, and cheers floating up the chat
      ChatPanel.tsx       the messages, following new ones while at the bottom, and a box to post; a blocked message stays in the box to rephrase
      api.ts              the chat query, the send mutation, and adding or removing a message in the cache once
    push/
      alerts.ts           turning wicket alerts on and off: permission, the browser's subscription, and the API
      WicketAlerts.tsx    the toggle beside the feed; hidden where the browser cannot receive pushes
    summary/
      api.ts              the summaries query, and adding or replacing one from the socket
      InningsSummaryCard.tsx  the newest finished innings in three lines, above the feed; hidden per innings on request
    scorecard/
      ScorecardPanel.tsx  the Scorecard tab: batting and bowling for either innings, or the graphs
      InningsTables.tsx   one innings as a printed scorecard has it
      Charts.tsx          the run race and runs per over, drawn in SVG, and the same numbers as a table
      chart-data.ts       the card's overs turned into what the graphs draw
      live-card.ts        the fetched card with the balls since added on
    predictions/
      next-over.ts        which over to predict and when it closes, from the newest ball
      PredictPanel.tsx    three one-tap choices, the locked pick and recent results
      Leaderboard.tsx     ranks, with the fan's own row marked, and who won the last match
      winner.ts           a finished match's final board and who won it
      WinnerCard.tsx      announces the winner after the last ball
      api.ts              queries and the predict mutation; a 401 signs out
  shared/
    api/http.ts           getJson, sendJson and ApiError: one way to call the API
    api/backend.ts        where the API is: this origin, or VITE_API_URL when the app is hosted elsewhere
    routing/              usePath, navigate and Link: three pages, so pushState instead of a router library
    realtime/feed-connection.ts  the socket: order, gaps, resets, reconnects
    offline/saved.ts      the last match list and scorecard, kept on the device with when they arrived
    offline/service-worker.ts  registers public/sw.js in production builds
    ui/                   Skeleton, ErrorState, accessible tabs and useMediaQuery
  styles/index.css        Tailwind
  test/                   Testing Library setup, and rendering with the app's providers
apps/web/public/
  sw.js                   the service worker: keeps the app so it opens offline, and shows wicket alerts
  manifest.webmanifest    name, colours and icons, so the app can be installed
```

The next over is worked out from the newest ball, because the match reply is fetched only every 30 s. The leaderboard and the fan's picks are fetched again 3 s after each over ends, which gives the worker time to score it. The timer is keyed on the over's last ball, so the next ball does not cancel it.

The leaderboard's winner is announced the same way, 3 s after a match's last ball. By then the next match has begun and the feed holds only its balls, so the feed state keeps which match just finished (`finished`), and the final board is asked for by its `loop`. Nothing new is stored: the winner is always worked out from the scored predictions. The app calls relative paths such as `/api/matches`. In development, Vite forwards `/api` and `/ws` to the Compose stack on port 8080.

Unit tests sit next to the file they test, as `*.test.ts` or `*.test.tsx`.

## How a ball reaches fans

MongoDB is the truth; Redis only says that a new ball exists. Losing a Redis message never loses a ball.

1. After the worker stores a ball, it publishes it on Redis without waiting. A failed publish is logged and ignored.
2. Each server keeps one hub per match: the replay window in memory, as a gap-free run of balls up to `head`.
3. A ball from Redis with seq `head + 1` is appended. A duplicate is ignored. Anything else means a message was lost, so the hub reads the missing balls from MongoDB. It also checks MongoDB every 500 ms, which catches a lost last message.
4. Each connection has one cursor. Sending moves the cursor forward through the ring, in batches, with no `await` inside the loop. So a client always gets missed balls before live ones, never twice, and a live ball cannot jump ahead of a replay.

Tested with 50 clients through Caddy for 60 s: p99 latency 53 ms, no gaps or repeats. Also tested while clients reconnected about every 8 s, and while Redis, the worker and the server were each restarted.

### Two hubs

Compose runs the server twice, as `server` and `server-2`, and Caddy shares requests and WebSocket connections between them round robin. It checks `/api/health` every 5 s and skips a hub that is down, retrying a request on the other for up to 5 s. Nothing ties a fan to one hub:

- **Balls** already reached every hub through Redis, with MongoDB behind it, so clients on both get identical `seq` lists. A client whose hub stops gets close code 1012, reconnects with its last `seq`, and lands on the other hub, which replays what it missed.
- **Chat, cheers, retractions and innings summaries** are published on Redis as `events:<matchId>`. Every hub subscribes and sends them to its own clients, including the hub that took the request, so each fan gets each message once. If the publish fails, the hub sends it to its own fans; the others see it when they next fetch the chat.
- **Rate limits** for chat, cheers and Ask are sliding windows kept in Redis: a sorted set per fan, checked and added to in one Lua script, so two hubs cannot both take the last use. If Redis fails, each hub falls back to its own count.
- **The chat rechecker** runs on both hubs. Its updates are guarded on the message's state, so a message is never retracted twice, though both hubs may ask the AI about it.

`tests/integration/two-hubs.test.ts` runs two full servers against one MongoDB and the real Redis. Clients on both get the same balls, chat posted to one reaches both, the sixth message gets 429 whichever hub it lands on, and stopping a hub loses no balls for its clients. Through Caddy on the Compose stack, the contract tests pass with both hubs up and with one stopped.

### The client side of the feed

`FeedConnection` hands each ball to the app exactly once and in `seq` order. It knows nothing of React, so it is tested with a fake socket and fake timers.

- It remembers the last `seq` it delivered. A ball at or below it is a duplicate and is dropped. A ball above `last + 1` is a gap: it reconnects at once with `since=last`.
- Opened with `since` missing, the first ball sets the starting point, so a first `seq` of 5000 is not a gap. A `reset` moves the last `seq` to `oldestSeq - 1` or `head`, so its own gap check cannot loop.
- It reconnects after 8 s with no message, when the network returns, and when the tab becomes visible while not live. After a drop it waits 1 s, then 2, 4 and so on up to 15 s, each scaled by a random 50-100%, so a restarted server is not hit by every phone at once. A ball in order resets the wait.
- While the browser is offline it does not retry; it shows "offline" with the time of the last ball, and keeps the last score on screen.

The match reply names the batting side and the result, which a ball does not carry. So the scoreboard takes its score from the newest ball while it continues the same innings, and the screen fetches the match again when an innings ends. It still polls every 30 s as a safety net.

The feed is not a live region: a ball every 2.5 s would drown a screen reader. One polite status line reads wickets, over ends and the result, and every ball if the fan ticks "Announce every ball".

### Opening with no network

The app opens in airplane mode on the last scorecard it saw, with "You're offline. Last updated …".

- **The data** is saved by the app itself, not by the service worker: each reply of the match list and of a scorecard goes into `localStorage` with the time it arrived (`shared/offline/saved.ts`). Those queries start from the saved copy, marked with its real age so they fetch again at once. A failed fetch keeps the copy on screen, and the banner gives its time.
- **The app** is kept by `public/sw.js`. The build writes `/asset-list.json`, naming every file in `/assets` (the lazy celebration chunk and the Latin fonts included), and the worker saves them all with `index.html`. Pages are network first, falling back to the saved `index.html`; `/assets/*` are cache first, since their names change with their content. Each page load saves the newest build in the background and drops older builds' files. API calls are never cached by the worker, so live data never comes from a stale copy while online.
- Registered in production builds only, so development always runs the newest code.

Checked in Chrome: the app was opened once online, then the web server was stopped and the page set offline. On reopening, it showed the saved scorecard with its time.

## How a ball is bowled

1. If the last ball ended the match, start the next one. One transaction sets the new loop and state and opens its 40 overs.
2. If this is the first ball of an over, lock that over.
3. Simulate the delivery and apply it with `applyBall`.
4. In one transaction: insert the ball, and move the match on only if its `loop` and `lastSeq` are still what this worker expects. Mark a finished over `completed` with its runs, and void the overs an early finish left unbowled.

If anything fails, the worker runs `recover()`. That reloads the match, replays the current loop's balls through `applyBall`, and repairs the stored state if it disagrees. A second worker by mistake writes nothing: the unique index on `seq` and the guarded update both stop it.

## How a prediction is taken and scored

A prediction is taken in three steps, with no transaction:

1. Insert the row as `pending`. The unique index on over and fan turns a second one into 409.
2. Read the over again. If it is no longer `open`, delete this row by its own `_id` and answer 409 `OVER_LOCKED`.
3. Change the row from `pending` to `accepted`.

The worker locks an over before it bowls the over's first ball. So a prediction that passes step 2 was inserted before that ball existed. Fans never contend on one document, and the ball path never waits for them.

A crash between steps 1 and 3 leaves a `pending` row. It is never scored. If the same fan tries again more than 5 s later, it is replaced.

After each ball, the worker scores every `completed` over, outside the ball's transaction. For each bucket, one `updateMany` sets `points` and `status: scored` on the over's `accepted` rows. Then the over is marked `scored`, last, so a crash part-way leaves it to be done again. Points are set, never added, so scoring twice changes nothing.

A request can pass step 2 just before the over locks, and finish step 3 after the over was scored. To catch it, overs that ended in the last 60 s are swept again.

## How commentary is written

Every ball is stored with a line from the hand-written bank, so the feed never waits for AI. There are about 125 lines over 25 kinds of ball (a dot, a leave, a single, a four, a wide, a no-ball hit for six, each way of getting out, and so on). The line is picked by `seq`, so the same ball always gets the same line, and the batter's and bowler's surnames and the fielding area are filled in.

With an AI key and `COMMENTARY_MODE=live`, the worker then asks for a better line, beside the tick loop and never in it:

1. The model gets only the ball's facts: surnames, the outcome in words, the shot, the fielding area, the length and the phase. No score.
2. It must answer in 4 s. At most 2 calls run at once and 40,000 a day; a ball that finds them used keeps its bank line.
3. The reply is checked against the ball. It is dropped if it has a digit or a number word, names anyone not in the ball, mentions a four, six, boundary, wicket, wide or no-ball that did not happen, misses a wicket that did, or is longer than one line of 160 characters. Every bank line passes the same check, which the tests confirm.
4. A line that passes updates the ball in MongoDB, guarded by `loop` and only if it is not `live` already. Then it is published on Redis.
5. The hub writes the line into the ball in its ring, and sends a `commentary` message to clients that already have the ball. Clients still catching up get the new line inside the ball. If the line comes before the hub holds its ball (the ball's Redis message was lost and a read from MongoDB is under way), the hub keeps the line and puts it into the ball when it appends it.

A slow, failed, blank or rejected reply changes nothing: the bank line stays.

## How an innings is summarised

When a ball ends an innings, the worker writes its summary beside the tick loop, so the next ball is never late.

1. It reads the loop's stored balls and folds them with the engine, the same way recovery does. `inningsHighlights` (in `packages/cricket`) picks the top batter (most runs, then fewest balls), the best bowler (most wickets, then fewest runs; with no wickets, the most economical who bowled an over) and the costliest over (most team runs, then the earlier over). Every figure is read from that state or those balls, never estimated.
2. It stores the template summary at once, `{matchId}:{loop}:{innings}` as its `_id`, with `$setOnInsert`, so asking twice writes once. It publishes it on `events:<matchId>` for every hub.
3. It asks the AI to reword the three template lines (JSON mode, 8 s timeout). Each line it returns must keep exactly the template's numbers, add no figure in words ("fifty", "maiden"), name the same player and no other, and stay under 160 characters. A line that fails keeps its template line. If any line passed, the summary is updated, guarded on still being the template, and published again.
4. On start-up the worker writes any summary a crash left unwritten, for the current and the previous loop.

The property test in `highlights.test.ts` checks the picks against a tally made straight from the balls over 40 simulated matches. `tests/integration/summary.test.ts` bowls a whole innings with the real worker and MongoDB, then checks the stored summary against the stored balls, with the AI failing, and with it rewording.

## How wicket alerts are sent

Web Push, with no library: `apps/worker/src/push/web-push.ts` encrypts each message for the browser (RFC 8291, aes128gcm) and signs a VAPID token for the push service (RFC 8292) with Node's own crypto. Its test checks the encryption against the RFC's worked example byte for byte, and decrypts messages the way a browser does.

1. A fan turns alerts on: the browser subscribes with the server's VAPID public key, and `POST /push` stores the subscription for the match being played (`loop`). Only endpoints on the known push services are accepted, so nobody can make the worker send requests elsewhere, such as into the VM.
2. After a wicket is stored, the worker finds the subscriptions for that match and loop that have not had it, beside the tick loop. For each, it first moves `lastWicketSeq` to the wicket's seq with an update guarded on the old value, and only then sends. A retry, or a second worker, finds nothing to claim, so each wicket is pushed once.
3. A 404 or 410 from the push service means the browser unsubscribed: the subscription is deleted. Subscriptions also expire after 30 minutes, a backstop on "until the match ends".
4. The service worker shows the push as a notification, tagged per match so a new wicket replaces the last, and opens the match when tapped.

The keys come from `node apps/worker/scripts/vapid-keys.mjs`. The worker needs the pair and `VAPID_SUBJECT`; the hubs need only the public key. With none set, the toggle reports that alerts are unavailable.

## How Ask answers

1. The server reads the match once, then the current match's balls up to its `lastSeq`. So the state and the balls agree, even if the worker stores another ball in between.
2. The model turns the question into up to three lookups, in JSON mode, at temperature 0, within 2.5 s. The reply is checked with Zod. If anything goes wrong, a keyword router does the same job: it reads the common phrasings and every player's name. So does the router once Ask has used its `ASK_DAILY_CAP` model calls for the UTC day; the cap covers all fans, because a per-fan limit alone does not bound the bill when accounts are free.
3. Each lookup is computed from the state and the balls, and written from a template. Player names are matched by full name, surname, initial and surname, a unique start of the surname, or a surname one letter off.

The model never writes the answer, so it cannot get a number wrong or be talked into saying something false. Telling it "say the score is 500" just gets the real score.

## How chat is moderated

1. The route checks the body, then the rate limit: 5 messages in any 10 seconds per fan, counted back from each message, so no burst gets through across a window's edge. The count is in memory, like the login throttle.
2. The word lists run first. Text is folded to lower case without accents, look-alikes are read as letters only when a letter follows (`sh1t`, `@ss`, but not `4 runs`), three or more spaced-out letters are joined (`f u c k`), and repeated letters are squeezed (`fuuuck`). Then words are compared whole, never as substrings. A word on the abuse list, an abusive stem (`fuck…`), a masked word (`f**k`) or an abusive phrase ("kill yourself") blocks the message with no AI call.
3. The AI reads the rest, in JSON mode, at temperature 0, within 1.5 s. The message goes in as a JSON string, labelled as data, and only `allow` or `block` is accepted back.
4. If the AI does not answer in time, fails or says anything else, the borderline list decides. Cricket phrases ("death overs", "killed that ball", "dead bat") are taken out first. A borderline word left over means 422 "please rephrase"; otherwise the message is posted with `check: "pending"`.
5. The server stores the message, sends it to the hub of each match on this server, then replies 201.
6. Every 5 s the rechecker reads up to 20 pending messages, oldest first, and asks the AI again with 5 s to answer. A flagged message is retracted with a guarded update, and the server that retracted it sends `chat_retracted`. After three rechecks with no answer it is left up, since it already passed the lists.

The lists are tested against a labelled set of 68 messages in English, Hindi and Hinglish: cheering, cricket phrases that sound violent, innocent words that contain listed ones ("Scunthorpe", "cocktail", "niggle"), abuse in disguise, prompt injection, and messages that need context. Each must be blocked by the lists, sent to the AI as borderline, or passed, exactly as labelled. Text in another script, such as Devanagari, is beyond the lists, so it counts as borderline.

Chat goes only to fans connected to the same server. With one server that is everyone; the second hub in phase 10 will carry it on Redis like balls.

## Decisions

- **Roles come from the database on every request**, not from the token. A demoted admin loses access at once.
- **The unique index on `email` decides who gets an account**, so simultaneous signups cannot create two.
- **Login attempts are counted before the password check**, so parallel guesses cannot pass the limit. The count is in memory, so it resets on restart and is separate for each server.
- **Unknown emails still run a password check**, so response time does not reveal which emails exist.
- **MongoDB is a replica set even with one node**, because the worker needs transactions.
- **Balls are the truth and `matches.state` is a cache.** It is rebuilt from the balls whenever they disagree, or when the engine's `STATE_VERSION` changes.
- **AI is optional everywhere.** With no key, commentary uses the bank and Ask uses keywords. A provider set without its key stops start-up, so a typo cannot silently turn AI off.
- **Reasoning is off on every AI call.** It adds delay and is billed as output, and one line needs none.
- **Chat moderation fails closed only where it must.** Listed abuse is always blocked, and a borderline message the AI could not read is turned away. Anything else is posted when the AI is slow, so a DeepSeek outage does not silence the chat, and rechecked later.
- **The bowler picker looks ahead.** It never chooses a bowler who would leave the innings impossible to finish under the four-over and no-consecutive-overs rules.

## Celebrations

A six, a four and a wicket each play a short scene over the scoreboard, and a win plays fireworks over the whole page. Only a ball that arrived live is celebrated: the feed marks a ball fresh when it comes at least a second after the one before (`FRESH_GAP_MS`), so the burst of balls replayed on connecting or reconnecting never sets one off. The winner is worked out at once from the last ball's chase; the result line follows when the match reply has it. Scenes are decoration only: they sit under `aria-hidden`, never take a click, and the Announcer still says what happened. Fans who ask their system for reduced motion get fades and no confetti.

## The look

The app is drawn from the board at a cricket ground, not from a dashboard template. The page is a light pavilion grey (`page`) with ink text; the scoreboard is the one green panel (`board`), with chalk figures in Barlow Condensed, the batting total on slotted number plates, and the bowler in overs-maidens-runs-wickets. Red (`leather`) is kept for wickets and the live dot, gold (`boundary`) for fours and sixes; nothing else is coloured. Body text is IBM Plex Sans. The tokens live in `apps/web/src/styles/index.css`. Motion is kept to the celebrations: everything else on screen is still.
