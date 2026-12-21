# Krikbuzz Live

A real-time cricket match centre with AI. The brief is in [docs/PROBLEM_STATEMENT.md](docs/PROBLEM_STATEMENT.md) and the design is in [Krikbuzz_Live_Implementation_Plan.md](Krikbuzz_Live_Implementation_Plan.md).

**Status:** phase 1 of 12 (health, signup, login, roles). Deployment comes after phase 7, so there is no live link yet.

## Develop

Needs Node 22.13 or later, pnpm 9 and Docker.

```bash
pnpm install
pnpm db:up          # throwaway MongoDB on port 27018
pnpm test           # unit and integration tests
pnpm typecheck
pnpm lint
```

## Run the full stack

1. Copy `infra/.env.example` to `infra/.env` and fill in the four secrets.
2. Start it: `docker compose -f infra/docker-compose.yml up -d --build --wait`
3. Create the admin. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your shell, then run:

   ```bash
   docker compose -f infra/docker-compose.yml exec -T -e ADMIN_EMAIL -e ADMIN_PASSWORD server node dist/seed-admin.js
   ```

4. With the same two variables and `TARGET_URL` set (for example `http://localhost`), run `pnpm test:contract`.

On Windows, if the build asks for `--allow=fs.read`, open the folder with a capital drive letter (`C:\`, not `c:\`).

## Deploy

On a Linux server with Docker, and a domain pointing at it with ports 80 and 443 open:

1. Clone the repo and create `infra/.env` as above, with `SITE_ADDRESS` set to the domain. Caddy then gets an HTTPS certificate by itself.
2. Follow steps 2 and 3 above.
3. From your own machine, run the contract tests with `TARGET_URL=https://your-domain`.

MongoDB has no public port.

## Assumptions

- Passwords need at least 6 characters.
- `demo` is the only match. For an admin, `simulate` on it answers "already running".
- Ten failed logins for one email within 5 minutes block that email until the 5 minutes end.
