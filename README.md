# Budget App

A self-hosted household budgeting app. You import bank and credit card CSV exports, the app categorizes transactions (with payee rules you can edit), links credit card payments to the matching bank withdrawals so spending is not counted twice, and shows monthly reports and budgets. It runs as one Node service (Fastify API that also serves the React web app) plus Postgres, packaged with Docker Compose. There is a single owner login.

For the design, see `docs/superpowers/specs/2026-11-28-budget-app-design.md`.

## Status

Verified by the author on a development machine: unit tests, API tests, web tests, and the Playwright end-to-end smoke test (log in, create an account, import a CSV, view the report).

NOT verified by the author: the Docker image build, `docker compose up`, and the backup container's healthcheck. The author did not have Docker available. The steps below follow the Dockerfile and `docker-compose.yml` as written, but the first real run is on your server, so treat that run as the verification (see "Verify" below).

## LAN only until the reverse proxy plan is done

Do not expose this app to the internet. Run it on your LAN only until the reverse proxy and TLS plan is done: [docs/superpowers/specs/2026-11-28-reverse-proxy-and-tls-plan.md](docs/superpowers/specs/2026-11-28-reverse-proxy-and-tls-plan.md).

Cookie security: the session cookie is `Secure` by default, and browsers only store `Secure` cookies over HTTPS (with `localhost` as the usual exception). So by default, logging in over plain `http://<server-ip>:3000` from another machine will not stay logged in. Two options until HTTPS is in place:

- Set `COOKIE_SECURE=false` in `.env`. Login then works from other machines over plain HTTP on the LAN, but the session cookie travels unencrypted and can be read by others on that network. Only the exact value `false` (case-insensitive) turns `Secure` off; anything else, or unset, keeps it on. Use this only on a LAN you trust, and remove it once HTTPS is set up.
- Stricter: leave `Secure` on and use an SSH tunnel (`ssh -L 3000:localhost:3000 <server>`, then open `http://localhost:3000`).

Neither option was tested on a real LAN deployment.

## Deploy with Docker Compose

Requirements: Docker with the Compose plugin.

1. Copy the example environment file and edit it:

   ```sh
   cp .env.example .env
   ```

2. Generate the owner password hash (from a checkout with Node 22+ and pnpm; this is a one-time step and can be done on any machine):

   ```sh
   pnpm install
   cd apps/api
   node -e "import('argon2').then(async ({default: a}) => console.log(await a.hash(process.argv[1], {type: a.argon2id})))" 'your-password-here'
   ```

   It prints only the hash (it starts with `$argon2id$`). It is the same argon2id call the app uses (`apps/api/src/auth/password.ts`) and does not touch the database. Typing the password on the command line leaves it in your shell history; clear that entry, or prefix the command with a space if your shell ignores such lines.

3. Set the values in `.env` (see the table below). Wrap `OWNER_PASSWORD_HASH` in single quotes.

4. Start everything:

   ```sh
   docker compose up -d --build
   ```

5. Verify:

   ```sh
   curl -s localhost:3000/api/health
   ```

   Expected: `{"status":"ok","db":"ok"}`. Then open `http://localhost:3000` and log in with `OWNER_EMAIL` and the password you hashed.

Services: `postgres` (data in the `pgdata` volume, published on `127.0.0.1:5432` only), `budget-app` (published on port 3000), and `backup` (see below). On start the app applies database migrations, then creates the owner login if no user exists yet.

## Environment variables

Set these in `.env` next to `docker-compose.yml`.

| Variable | Used by | Meaning |
| --- | --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Compose | Credentials and database name for the Postgres container. Compose also builds the app's `DATABASE_URL` and the backup container's connection from these. Required. |
| `OWNER_EMAIL` | app | Email of the owner login. Used only on first start, while no user exists. Required for the first start. |
| `OWNER_PASSWORD_HASH` | app | argon2id hash of the owner password (never the plain password). The app refuses to start the first time if it is missing, is not a complete argon2id hash, or is weaker than m=19456, t=2. Single-quote it in `.env`, because Compose interpolates `$` and would truncate it. Used only on first start; changing it later does not change the existing account. |
| `DATABASE_URL` | app | Postgres connection string. Under Compose it is set for you from the `POSTGRES_*` values; you only set it yourself when running the app outside Compose. |
| `PORT` | app | Port the app listens on inside the container. Compose fixes it at `3000`; the app defaults to `3000` when unset. |
| `TRUST_PROXY` | app | Default `false`. When `true` (or `1`), the app trusts `X-Forwarded-For`, so login rate limiting sees the real client IP behind a reverse proxy. Set it only when a TLS reverse proxy is in front, and then publish the app port on `127.0.0.1` only. Leave it off when the app is reachable directly, because the header could then be spoofed. |
| `COOKIE_SECURE` | app | Default is `Secure` cookies. Set to exactly `false` to drop the `Secure` flag for LAN-only plain HTTP (see above). |
| `SESSION_SECRET` | none | Reserved. The v1 code does not read it (sessions are random tokens stored hashed in the database), so you do not need to set it. |

## Backups and restore

The `backup` service runs `deploy/backup.sh` once at start and then every 24 hours. It writes `budget-YYYYMMDD.dump` (a `pg_dump` custom-format file) to the `backups` volume (`/backups` in the container) and deletes dumps older than 14 days. Its healthcheck fails if no dump is newer than about 26 hours.

List and copy dumps out of the volume:

```sh
docker compose exec backup ls -l /backups
docker compose cp backup:/backups/budget-YYYYMMDD.dump .
```

The `backups` volume lives on the same host as the database. Copy dumps somewhere else regularly; a disk failure would take both.

`deploy/restore.sh <dump>` restores a dump into a scratch database named `budget_restore_test` (override with `RESTORE_DB`, which must end in `_restore_test`). It drops and recreates that scratch database, and refuses to run if it is the live database or if it cannot determine the live database name. It needs `DATABASE_URL` set and `psql` and `pg_restore` installed. It does not touch the live database, so it is for checking that a backup is usable. Example, run inside the backup container (which has the Postgres client tools and `DATABASE_URL`):

```sh
docker compose exec backup bash /deploy/restore.sh /backups/budget-YYYYMMDD.dump
```

To recover the live data, restore into the scratch database first, inspect it, and then move data over deliberately (for example with `pg_dump` from the scratch database). The scripts do not automate replacing the live database.

`deploy/restore.test.sh` runs a backup and restore round trip against the test database (`DATABASE_URL_TEST`) and drops its scratch database afterward. Run `DATABASE_URL_TEST=... bash deploy/restore.test.sh`.

## Development and tests only

Needs Node 22+, pnpm, and a local Postgres.

```sh
pnpm install
pnpm --filter @budget/api build
pnpm --filter @budget/web dev        # Next.js dev server on :5173, proxies /api to :3000
pnpm --filter @budget/api start      # run the built API (needs DATABASE_URL, OWNER_*)
```

Scripts that exist: root `pnpm test` (runs `pnpm -r test`); `@budget/api`: `build`, `start`, `test`; `@budget/web`: `dev`, `build`, `test`.

Unit, API and web tests (the API tests share one database and truncate its tables, so use a throwaway database, never the live one):

```sh
DATABASE_URL_TEST=postgres://budget:change-me@localhost:5432/budget_test pnpm -r test
```

Playwright end-to-end smoke test (there is no package script for it; run it from `apps/web`). It drops and recreates a database named `budget_e2e`, builds web and API, serves them on a local port, and drives a browser:

```sh
cd apps/web
npx playwright install chromium   # first time only
npx playwright test
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `E2E_PG_URL` | `postgres://$USER@localhost:5432` | Postgres server URL without a database name; the test uses `budget_e2e` on it. |
| `E2E_PORT` | `3101` | Port for the test server. |
| `E2E_OWNER_EMAIL` | `owner@e2e.test` | Test owner email. |
| `E2E_OWNER_PASSWORD` | random per run | Test owner password. |
| `E2E_OWNER_PASSWORD_HASH` | generated from the password | Test owner hash. |
