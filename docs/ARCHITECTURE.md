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
