# Architecture

What exists today. The full design is in the [implementation plan](../Krikbuzz_Live_Implementation_Plan.md).

```
client -> Caddy (HTTPS, one origin) -> server (Express) -> MongoDB (one-node replica set)
```

- `packages/contracts`: Zod schemas and types shared by the server and, later, the web app.
- `apps/server`: `createApp({db, jwtSecret, now})` takes everything it depends on, so tests can control the clock and the database.
- `tests/integration`: the app against a real MongoDB. `tests/contract`: any running deployment, over HTTP.

## Decisions

- **Roles come from the database on every request**, not from the token. A demoted admin loses access at once.
- **The unique index on `email` decides who gets an account**, so simultaneous signups cannot create two.
- **Login attempts are counted before the password check**, so parallel guesses cannot pass the limit. The count is in memory, so it resets on restart and is separate for each server.
- **Unknown emails still run a password check**, so response time does not reveal which emails exist.
- **MongoDB is a replica set even with one node**, because later phases need transactions.
