# API

Send and receive JSON. Authenticated calls need `Authorization: Bearer <token>`. Tokens last 24 hours.

Every error looks like this:

```json
{ "error": { "code": "EMAIL_TAKEN", "message": "An account with this email already exists." } }
```

| Endpoint | Auth | Success | Errors |
|---|---|---|---|
| `GET /api/health` | none | 200 `{"status":"ok"}` | |
| `POST /api/auth/signup` `{email, password, name}` | none | 201 `{token, user}` | 400, 409 `EMAIL_TAKEN` |
| `POST /api/auth/login` `{email, password}` | none | 200 `{token, user}` | 400, 401 `BAD_CREDENTIALS`, 429 `TOO_MANY_ATTEMPTS` |
| `GET /api/matches` | none | 200 `{matches}` | |
| `GET /api/matches/:id/balls?since=` | none | 200 `{balls, oldestSeq, truncated?}` | 400, 404 `MATCH_NOT_FOUND` |
| `GET /api/matches/:id/scorecard` | none | 200, see below | 404 |
| `GET /api/matches/:id/summaries` | none | 200 `{summaries}`, see Innings summaries | 404 |
| `POST /api/matches/:id/predictions` `{innings, over, bucket, loop?}` | fan | 201 `{prediction}` | 400, 401, 404, 409 `ALREADY_PREDICTED` or `OVER_LOCKED`, 503 `TRY_AGAIN` |
| `GET /api/matches/:id/predictions/me` | fan | 200 `{predictions}` | 401, 404 |
| `GET /api/matches/:id/leaderboard?loop=` | optional | 200 `{loop, leaderboard, me}` | 400, 404 |
| `GET /api/matches/:id/chat` | none | 200 `{messages}` | 404 |
| `POST /api/matches/:id/chat` `{text}` | fan | 201 `{message}` | 400, 401, 404, 422 `MESSAGE_BLOCKED` or `MESSAGE_UNCHECKED`, 429 `TOO_MANY_MESSAGES` |
| `POST /api/matches/:id/cheers` `{cheer}` | fan | 202 `{cheer}` | 400, 401, 404, 429 `TOO_MANY_CHEERS` |
| `POST /api/matches/:id/ask` `{question}` | fan | 200 `{answer, …}` | 400, 401, 404, 429 `TOO_MANY_QUESTIONS` |
| `GET /api/push/key` | none | 200 `{publicKey}`, null when alerts are off | |
| `POST /api/matches/:id/push` `{subscription}` | fan | 201 `{matchId, loop, expiresAt}` | 400, 401, 404, 429 `TOO_MANY_SUBSCRIPTIONS`, 503 `PUSH_UNAVAILABLE` |
| `DELETE /api/matches/:id/push` `{endpoint}` | fan | 204 | 400, 401 |
| `POST /api/matches/:id/simulate` | admin | 200 `{matchId, status}` | 401 `UNAUTHENTICATED`, 403 `ADMIN_ONLY`, 404 |
| `GET /api/admin/overview?match=` | admin | 200, see Admin | 401, 403 |
| `GET /api/admin/matches/:id/chat` | admin | 200 `{messages}` | 401, 403, 404 |
| `POST /api/admin/chat/:messageId/retract` | admin | 200 `{id, removed}` | 401, 403, 404 `MESSAGE_NOT_FOUND` |

`user` is `{id, email, name, role}`, where `role` is `fan` or `admin`. Signup always creates a fan.

Bodies over 10 KB get 413 `BODY_TOO_LARGE`.

Browsers may call the API from the origins in `CORS_ORIGINS` only. Requests may send `Authorization` and `Content-Type`; no cookies are used.

## Matches

Each entry in `matches` has `id`, `name`, `status`, `teams`, `lastSeq`, `loop`, `innings`, `battingTeamId`, `score`, `nextOver`, `complete` and `result`.

- `score` is `{runs, wickets, legalBalls, overs, runRate, target}`. `overs` counts legal balls only, such as `"14.4"`.
- `nextOver` is `{loop, innings, over}`: the over fans should predict.
- Three matches are played at once: `demo`, `kol-del` and `blr-hyd`, always listed in that order. Each plays forever, on its own `seq` and `loop`. Each full match is one `loop`, and the next starts on the next ball. The side batting first alternates.

## Balls

`since` must be a whole number, 0 or more. If it is missing, it counts as 0. The reply holds every ball with `seq` greater than `since`, oldest first.

**Replay window:** only the current match and the two before it are replayed, which is about 30 minutes and 750 balls. `oldestSeq` is the first ball kept. If `since` is older than that, the reply starts at `oldestSeq` and adds `truncated: true`. `since=0` means "everything you keep" and is never marked truncated. This differs from the brief's "every ball after seq", on purpose: an unlimited replay would grow by about 35,000 balls a day.

A ball:

```json
{
  "type": "ball", "matchId": "demo", "seq": 5123, "loop": 21,
  "innings": 1, "over": 15, "overText": "14.4", "legal": true,
  "strikerId": "p4", "strikerName": "V. Menon", "nonStrikerId": "p6",
  "bowlerId": "q9", "bowlerName": "E. Narayan",
  "runs": 1, "batRuns": 1, "extras": 0, "extraType": null,
  "shot": "drive", "zone": "cover", "length": "full",
  "wicket": null, "overRuns": 3,
  "overComplete": false, "inningsComplete": false, "matchComplete": false,
  "score": { "runs": 112, "wickets": 3, "legalBalls": 88, "overs": "14.4", "runRate": 7.64, "target": null },
  "commentary": "E. Narayan to V. Menon, one run, drive to cover.",
  "commentarySource": "template",
  "createdAt": "2026-12-22T10:00:00.000Z"
}
```

- `seq` starts at 1 and never resets, even when a new match starts.
- `over` counts from 1: over 1 is balls `0.1` to `0.6`. `overText` labels the delivery. A wide or no-ball has the same label as the ball that replaces it.
- `runs` is the team total for the ball, `batRuns` the batter's share and `extras` the rest. `extraType` is `wide`, `noball`, `bye`, `legbye` or `null`.
- `wicket` is `null` or `{kind, playerOutId, bowlerCredited, newBatterId, strikerAfterId}`. `kind` is `bowled`, `caught`, `lbw`, `stumped` or `runout`.
- `overRuns` is the team total for the over so far, extras included.
- `score` is the score after this ball.
- `commentary` is one line about the ball, with no numbers in it. `commentarySource` is `bank` (a hand-written line, there at once), `live` (an AI line that replaced it, a second or two later) or `template` (balls stored before phase 6).

## WebSocket

Connect to `/ws?matchId=demo&since=<seq>`. Every message is JSON. A ball is exactly the same object as in `GET /balls`.

| `since` | What you get |
|---|---|
| Missing | New balls only |
| `0` | Every ball in the replay window, then new ones |
| A seq in the window | Every ball after it, in order, then new ones |
| Older than the window | `{"type":"reset","reason":"expired","oldestSeq":n}`, then the whole window |
| Ahead of the server | `{"type":"reset","reason":"ahead","head":n}`, then new balls |
| Not a whole number, or no `matchId` | The socket closes with code 1008 |

- A reconnecting client sends the last `seq` it has. Missed balls always arrive before live ones, each exactly once.
- After a `reset`, set your last seq to `oldestSeq - 1` or `head`, or your gap check will keep reconnecting.
- The server pings every 25 s and drops a client that misses a pong. It closes sockets with 1012 when it restarts: reconnect with your last `seq`.
- A client that cannot keep up (over 1 MB waiting to be sent for 10 s) is dropped. Reconnect to catch up.
- When an AI line replaces a ball's bank line, clients that already have the ball get `{"type":"commentary","matchId":"demo","ballSeq":n,"text":"…","source":"live"}`. Replace that ball's `commentary` and set its `commentarySource` to `live`. It has no `seq` of its own, so it does not move your last seq. A client that has not had the ball yet gets the new line inside the ball instead. A client that connected without `since` may get the line for the ball that was newest when it joined, which it was never sent: ignore a line for a ball you do not hold. The line may never come: the bank line is a complete answer.
- Chat is on the same socket. A new message is `{"type":"chat","message":{…}}`, the same object `POST /chat` returns. A message a later check flagged is `{"type":"chat_retracted","matchId":"demo","id":"…"}`: remove it. Neither has a `seq`, and neither is replayed: after a reconnect, fetch `GET /chat` again for what you missed.
- When an innings ends, `{"type":"summary","summary":{…}}` arrives, the same object `GET /summaries` lists. A few seconds later the same innings may come again with `"source":"ai"`: replace the first. No `seq`, no replay.
- With two hubs, every hub sends chat, retractions, cheers and summaries to its own clients, so it makes no difference which hub a client is on.

## Predictions

Fans predict the runs in an over, extras included: `bucket` is `0-5`, `6-10` or `11+`. `over` counts from 1, so over 8 is balls `7.1` to `7.6`.

- **Which overs:** any over not yet started in the current match. The app offers `nextOver` from `GET /api/matches`. Set `PREDICTION_WINDOW=next` on the server to accept only that one.
- **The next match:** during the last over, over 1 of the next match opens. Send its `loop` explicitly. Without `loop`, the current match is meant, and an over that has started gets 409. It is never moved to the next match.
- **Locking:** an over locks just before its first ball. A prediction for it then gets 409 `OVER_LOCKED`, and so does every retry. One prediction per fan per over: a second gets 409 `ALREADY_PREDICTED`, even when 20 identical requests arrive at once.
- **503 `TRY_AGAIN`** is rare, and safe to retry.
- **Scoring:** after the over, 10 points for the right bucket and 3 for a neighbouring one, on either side. So `6-10` neighbours both others, and `0-5` and `11+` are two apart. An over cut short by the end of an innings is scored on its actual runs. An over never bowled is `void`, and its predictions score nothing.

A prediction:

```json
{ "matchId": "demo", "loop": 21, "innings": 1, "over": 8, "bucket": "6-10", "status": "scored", "points": 10 }
```

`status` is `accepted` until the over is scored, then `scored` or `void`. `points` is `null` until scored. `GET /predictions/me` lists the caller's predictions for this match and the one before, newest first.

## Leaderboard

```json
{ "loop": 21, "leaderboard": [{ "rank": 1, "userId": "…", "name": "Asha", "points": 23, "exact": 2 }], "me": null }
```

- Points for one match. Without `?loop=`, the board shows the match that just finished until the new one scores its first over, so the final over's points don't vanish. `loop` says which match it is.
- Sorted by points, then exact hits, then user id. Equal points and exact hits share a rank: 1, 1, 3.
- A fan appears, on zero, as soon as they predict.
- The top 50 are listed. `me` is the caller's own entry wherever they are, when a valid token is sent, or `null`.
- The board is cached for 2 seconds.

## Ask

`POST /api/matches/:id/ask` with `{"question": "Who is the top scorer?"}`. Fans only (401 without a token). The question is 1 to 300 characters, or 400 `INVALID_INPUT`.

```json
{ "answer": "Top scorer in the second innings: H. Raghavan (28 off 23 balls).", "refused": false, "asOfSeq": 1240, "asOfOver": "6.4", "via": "ai" }
```

- Every number and name in `answer` is computed from the stored match as of ball `asOfSeq`, and written from a template. The AI only chooses which lookups to make, from a fixed list of 14: score, run rate, the chase, top scorer, a batter, best bowler, a bowler, the last wicket, fall of wickets, boundaries, extras, who is at the crease, one over ball by ball, and the last few balls. Up to three per question.
- `via` is `ai` when the AI read the question, or `keywords` when there is no AI key, or it was slower than 2.5 s, failed, or replied with something that did not fit. The answer is the same kind either way.
- A question the match data cannot answer is still a 200, with `refused: true` and `reason`: `unsupported` (not about this match, such as predictions or the weather), `unknown_player` (no such player in this match) or `unavailable` (no ball bowled yet). `answer` then says so in words.
- 30 questions a minute per fan, then 429 `TOO_MANY_QUESTIONS`.

## Chat

`POST /api/matches/:id/chat` with `{"text": "What a catch!"}`. Fans only (401 without a token). Control characters and runs of spaces become one space; the text is then 1 to 280 characters, or 400 `INVALID_INPUT`.

```json
{ "message": { "id": "6767…", "matchId": "demo", "userId": "6750…", "name": "Asha", "text": "What a catch!", "createdAt": "2026-12-26T10:00:00.000Z" } }
```

- **Rate limit:** 5 messages in any 10 seconds per fan, counted back from each message. The sixth gets 429 `TOO_MANY_MESSAGES`. A blocked message counts too.
- **Moderation**, in this order: word lists, then the AI with a 1.5 s limit.

| Case | Result |
|---|---|
| Abuse on the word list | 422 `MESSAGE_BLOCKED`, even if the AI is down |
| The AI flags it | 422 `MESSAGE_BLOCKED` |
| The AI clears it | 201 |
| The AI is slow or fails, and the message has a borderline word | 422 `MESSAGE_UNCHECKED`: "couldn't be checked, please rephrase" |
| The AI is slow or fails, anything else | 201, rechecked in the background; if flagged, it is retracted and every fan gets `chat_retracted` |
| No AI key | the word lists alone; borderline messages get 422 `MESSAGE_UNCHECKED` |

- Words are matched whole after normalising (case, accents, `sh1t`, `f u c k`, `fuuuck`, `f**k`), never as substrings, so "Gandhi", "chutney" and "Scunthorpe" pass. So do cricket phrases such as "death overs", "dead bat" and "killed that ball".
- The AI sees the message only as quoted data, and only `{"verdict":"allow"}` or `{"verdict":"block"}` is accepted from it, so a message cannot instruct the moderator.
- After the message is stored it is sent on the WebSocket to every fan of the match, then returned.

`GET /api/matches/:id/chat` returns the newest 50 visible messages, oldest first, to anyone. Messages expire after 24 hours.

### Cheers

`POST /api/matches/:id/cheers` with `{"cheer": "🔥"}`: one of 🔥 👏 😮 😭 🎉. It is sent to every fan of the match as `{"type":"cheer","matchId":"demo","cheer":"🔥"}` and never stored, so there is nothing to fetch or replay. 10 in any 10 seconds per fan, counted apart from messages.

## Admin

Every `/api/admin` route is for admins: 401 without a token, 403 `ADMIN_ONLY` for a fan. The role is read from the database on each request.

- `GET /api/admin/overview`: one match, `demo` unless `?match=` names another (`loop`, `lastSeq`, `innings`, `score`, `complete`, `lastBallAt`), the AI provider and model (null with no key), Ask's and moderation's calls today against their caps, balls today and how many have a live AI line, chat posted, awaiting recheck and removed in the last 24 hours, and the number of fans and admins. `serverTime` lets a client work out the last ball's age without trusting its own clock.
- `GET /api/admin/matches/:id/chat`: the newest 100 messages, newest first, removed ones included, each with `status` (`visible` or `retracted`) and `awaitingRecheck`.
- `POST /api/admin/chat/:messageId/retract`: removes a message for everyone, who get `chat_retracted` on the WebSocket. `removed` is false if it was already removed; nothing is sent again.

The web app's admin page is at `/admin`.

## Innings summaries

`GET /api/matches/:id/summaries` lists the summaries of this match's finished innings and the last match's, newest first, at most four. Each is:

```json
{
  "matchId": "demo", "loop": 35, "innings": 1,
  "battingTeam": { "id": "mum", "name": "Mumbai Monsoons", "shortName": "MUM" },
  "score": { "runs": 173, "wickets": 3, "legalBalls": 120, "overs": "20.0", "runRate": 8.65, "target": null },
  "highlights": [
    { "kind": "batter", "playerId": "p3", "name": "V. Menon", "runs": 68, "balls": 41, "fours": 5, "sixes": 4 },
    { "kind": "bowler", "playerId": "q9", "name": "K. Iqbal", "wickets": 2, "runs": 24, "overs": "4.0" },
    { "kind": "over", "over": 18, "runs": 21, "bowlerId": "q7", "bowlerName": "S. Pillai" }
  ],
  "lines": ["V. Menon top-scored with 68 off 41 balls, with 4 sixes.", "K. Iqbal took 2 for 24 in 4 overs.", "The 18th over, from S. Pillai, went for 21."],
  "source": "template",
  "createdAt": "2026-12-27T10:15:02.000Z"
}
```

`highlights` are always the top batter, the best bowler and the costliest over, in that order, with figures from the stored balls. `lines` has one line per highlight. `source` is `ai` when at least one line was reworded by the AI; every line keeps its highlight's figures either way.

## Wicket alerts

A fan's browser subscribes with the key from `GET /api/push/key`, then sends what `PushSubscription.toJSON()` gives as `subscription`: `{endpoint, keys: {p256dh, auth}}`. The endpoint must be an https URL on a browser push service (Google, Mozilla, Apple or Microsoft); anything else gets 400, so a subscription cannot point the server at another address.

- Alerts are for the match being played, or the next one if it has just ended, and stop when it ends: `loop` in the reply says which match. Subscribing the same browser again moves it to the current match.
- Each wicket sends one push per subscription: `{"title":"Wicket! MUM 120/4","body":"V. Menon caught off K. Iqbal (14.2 overs)","tag":"wicket-demo","url":"/match/demo"}`. The push service may hold it for 2 minutes for a phone that is offline.
- A fan may have alerts on in 5 browsers per match. `DELETE` turns one off; only its own fan can.

## Scorecard

`{matchId, lastSeq, loop, complete, result, teams, current, innings}`. `current` names the striker, non-striker and bowler. Each innings has its `score`, `extras`, batting card, bowling card, fall of wickets, the players yet to bat, and `overs`: `[{over, runs, wickets}]`, oldest first, for the graphs. The over in progress counts its balls so far.
