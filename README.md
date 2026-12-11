# OpenMat

Free, open-source software for running wrestling tournaments: registration, weigh-ins, youth "Madison" grouping, brackets, mat scheduling, live table scoring, and on-deck / in-the-hole alerts for fans.

Built so a tournament director, not a programmer, can run it.

**Status:** early. The core logic is done. The web app covers event setup, registration, weigh-ins and youth grouping; brackets, table scoring and the live mat board are next. See [PLAN.md](PLAN.md).

## Core logic

- `packages/core`: pure TypeScript logic, no UI or database.
  - Age divisions (8U/10U/12U/14U by birth year)
  - Youth weight grouping: groups kids of similar weight (default within 10%), flags anything outside the rules, and supports moving a kid **up** an age or weight group (never down)
  - Round robin pairings and pool standings with tiebreakers
  - Official weight classes (NFHS, USAW kids) and weigh-in checks
  - Single and double elimination brackets (consolation, true second, byes, draws that keep teammates apart)
  - Mat scheduler with rest between matches, bout numbers, and live on deck / in the hole estimates
  - Rulesets (high school, USAW kids, college, freestyle, Greco-Roman) and live bout scoring with full correction history

## Packages and apps

- `apps/api`: Fastify + Postgres (Drizzle) API. Staff sign in with secret links (director, weigh-in, one per mat), no accounts.
- `apps/web`: React + Vite web app (setup wizard, director dashboard, weigh-in station, public event page).

## Development

Requires Node 24+, pnpm and Docker.

```sh
pnpm install
pnpm db:up        # Postgres in Docker on port 5433
pnpm db:migrate
pnpm dev          # API on :3001, web on http://localhost:5173
pnpm test         # core + API tests (API tests use the openmat_test database)
pnpm typecheck
```

Environment variables for the API (all optional in development):

- `DATABASE_URL`: Postgres connection (default: the Docker dev database)
- `PUBLIC_BASE_URL`: where the web app is served, used in emailed links (default `http://localhost:5173`)
- `SMTP_URL` / `MAIL_FROM`: send real email (e.g. `smtps://user:pass@smtp.example.com:465`). In development without it, emails are printed to the API log; in production their bodies are redacted from logs by default (`REDACT_EMAIL_LOGS=0` overrides), so set SMTP for real events.
- `TRUST_PROXY=1`: behind a reverse proxy, so rate limits see real client IPs

To try it with realistic data: `pnpm --filter @openmat/api demo` creates two tournaments mid-event and prints their director links.

### Production

```sh
pnpm --filter @openmat/web build            # static web app in apps/web/dist
pnpm --filter @openmat/api build            # bundled server in apps/api/dist
pnpm --filter @openmat/api migrate:prod
cd apps/api && NODE_ENV=production WEB_CONCURRENCY=4 STATIC_DIR=../web/dist HOST=0.0.0.0 PORT=3001 node dist/main.js
```

- `WEB_CONCURRENCY`: worker processes, about one per CPU core.
- `STATIC_DIR`: serve the web app from the same server (simplest hosting). Or put `apps/web/dist` on a CDN.
- Put a CDN in front of `/api`: anonymous reads send `Cache-Control: public, max-age=2` and an ETag, so the CDN absorbs viewer traffic. Staff requests are `private, no-store`.

If a director lost their link and gave no email: `pnpm --filter @openmat/api director-link <event slug>` prints a new one.

First time only, create the test database:
`docker exec openmat-db psql -U openmat -c "create database openmat_test"`

## License

MIT
