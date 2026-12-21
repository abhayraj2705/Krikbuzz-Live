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
| `POST /api/matches/demo/simulate` | admin | 200 `{matchId, status}` | 401 `UNAUTHENTICATED`, 403 `ADMIN_ONLY`, 404 |

`user` is `{id, email, name, role}`, where `role` is `fan` or `admin`. Signup always creates a fan.

Bodies over 10 KB get 413 `BODY_TOO_LARGE`.

## Matches

Each entry in `matches` has `id`, `name`, `status`, `teams`, `lastSeq`, `loop`, `innings`, `battingTeamId`, `score`, `nextOver`, `complete` and `result`.

- `score` is `{runs, wickets, legalBalls, overs, runRate, target}`. `overs` counts legal balls only, such as `"14.4"`.
- `nextOver` is `{loop, innings, over}`: the over fans should predict.
- The demo plays forever. Each full match is one `loop`, and the next starts on the next ball. The side batting first alternates.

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

## Scorecard

`{matchId, lastSeq, loop, complete, result, teams, current, innings}`. `current` names the striker, non-striker and bowler. Each innings has its `score`, `extras`, batting card, bowling card, fall of wickets and the players yet to bat.
